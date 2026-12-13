// プロセス内メモリによる回数制限（固定ウィンドウ）
// 本番は1インスタンスで動かす前提。再起動・休止からの復帰でカウントは消えるため、
// 消えると困る上限（イベント作成数・イベントごとの参加登録数）はDBの件数でも確認する（lib/events.ts）
// IPアドレスはこのメモリ上にのみ最長1時間保持し、DB・ログには保存しない
export class RateLimitError extends Error {
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super("rate limited");
    this.retryAfterSec = retryAfterSec;
  }
}

type Bucket = { count: number; reset: number };

// proxy.ts とルート処理は別モジュールとして読み込まれるため、同じプロセス内で共有する
const g = globalThis as unknown as { __rateBuckets?: Map<string, Bucket> };
const buckets = (g.__rateBuckets ??= new Map<string, Bucket>());

// 送信元IPを詐称して大量のキーを作られてもメモリを使い切らないようにする
const MAX_BUCKETS = 20_000;

export type Limit = { limit: number; windowMs: number };

export function hit(key: string, { limit, windowMs }: Limit, now = Date.now()) {
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    if (!b && buckets.size >= MAX_BUCKETS) {
      for (const [k, v] of buckets) if (v.reset <= now) buckets.delete(k);
      if (buckets.size >= MAX_BUCKETS) throw new RateLimitError(60);
    }
    b = { count: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (b.count > limit) throw new RateLimitError(Math.max(1, Math.ceil((b.reset - now) / 1000)));
}

export function resetRateLimits() {
  buckets.clear();
}

export function bucketCount() {
  return buckets.size;
}

const MIN = 60_000;

// 上限。通常の利用（1人が数十回クリックして自動保存する、数十人が同じイベントに回答する）では届かない値にする
export const LIMITS = {
  // IPごと・操作ごと
  createEvent: { limit: 10, windowMs: 10 * MIN },
  register: { limit: 30, windowMs: 10 * MIN },
  update: { limit: 300, windowMs: 10 * MIN },
  read: { limit: 300, windowMs: 10 * MIN },
  admin: { limit: 120, windowMs: 10 * MIN },
  confirm: { limit: 20, windowMs: 10 * MIN },
  remove: { limit: 20, windowMs: 10 * MIN },
  google: { limit: 120, windowMs: 10 * MIN },
  // IPごと・全リクエスト（ページ表示を含む。proxy.ts で適用）
  request: { limit: 1200, windowMs: 10 * MIN },
  // イベントごと（IPを変えても同じイベントへの集中を抑える）
  eventRead: { limit: 3000, windowMs: 10 * MIN },
  eventRegister: { limit: 100, windowMs: 10 * MIN },
  eventWrite: { limit: 1500, windowMs: 10 * MIN },
  // サービス全体
  createEventGlobal: { limit: 200, windowMs: 60 * MIN },
  writeGlobal: { limit: 6000, windowMs: 10 * MIN },
  googleGlobal: { limit: 1000, windowMs: 10 * MIN },
  requestGlobal: { limit: 30_000, windowMs: 10 * MIN },
  // 利用状況の記録（画面操作の通知）
  metrics: { limit: 300, windowMs: 10 * MIN },
  metricsGlobal: { limit: 20_000, windowMs: 10 * MIN },
  // 運営者用ダッシュボード: ログインの試行（IPごと・全体）と集計APIの取得
  opsLogin: { limit: 10, windowMs: 15 * MIN },
  opsLoginGlobal: { limit: 50, windowMs: 15 * MIN },
  opsApi: { limit: 300, windowMs: 10 * MIN },
} satisfies Record<string, Limit>;

export type LimitName = keyof typeof LIMITS;

const IP_RE = /^[0-9A-Fa-f:.]{2,45}$/;

// 送信元IP
// - 本番（Railway）: エッジプロキシが付ける X-Real-IP のみを使う（公式資料で送信元IPとして案内されているヘッダー）
//   X-Forwarded-For はクライアントが任意に付けられるため使わない
// - 開発: X-Real-IP があれば使い、なければ "local"
// X-Real-IP の詐称に備え、IP単位の上限だけでなくイベント単位・全体の上限も併用する
export function clientIp(headers: Headers, production = process.env.NODE_ENV === "production"): string {
  const v = headers.get("x-real-ip")?.trim() ?? "";
  if (IP_RE.test(v)) return v;
  return production ? "unknown" : "local";
}

export function limitRequest(req: Request, name: LimitName) {
  hit(`${name}:${clientIp(req.headers)}`, LIMITS[name]);
}

export function limitKey(name: LimitName, key: string) {
  hit(`${name}:${key}`, LIMITS[name]);
}

// 書き込み系の共通制限: IP単位の操作別上限、イベント単位（指定時）、サービス全体
export function limitWrite(req: Request, name: LimitName, event?: { id: string; limit: "eventRegister" | "eventWrite" }) {
  limitRequest(req, name);
  // 形式外のIDごとにカウンターを作らない（存在しないイベントは後段で404）
  if (event) limitKey(event.limit, /^[0-9A-Za-z]{12}$/.test(event.id) ? event.id : "invalid");
  limitKey("writeGlobal", "all");
}

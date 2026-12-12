// プロセス内メモリによる回数制限（固定ウィンドウ）
// 本番は1インスタンスで動かす前提。再起動・再デプロイ・休止からの復帰でカウントは消える
export class RateLimitError extends Error {
  retryAfterSec: number;
  constructor(retryAfterSec: number) {
    super("rate limited");
    this.retryAfterSec = retryAfterSec;
  }
}

type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();

export type Limit = { limit: number; windowMs: number };

export function hit(key: string, { limit, windowMs }: Limit, now = Date.now()) {
  if (buckets.size > 5000) {
    for (const [k, b] of buckets) if (b.reset <= now) buckets.delete(k);
  }
  let b = buckets.get(key);
  if (!b || b.reset <= now) {
    b = { count: 0, reset: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (b.count > limit) throw new RateLimitError(Math.max(1, Math.ceil((b.reset - now) / 1000)));
}

export function resetRateLimits() {
  buckets.clear();
}

const MIN = 60_000;

// 操作ごとの上限（IPごと）。自動保存は1クリックごとに送るため多めにする
export const LIMITS = {
  createEvent: { limit: 10, windowMs: 10 * MIN },
  createEventGlobal: { limit: 200, windowMs: 60 * MIN },
  register: { limit: 30, windowMs: 10 * MIN },
  update: { limit: 300, windowMs: 10 * MIN },
  read: { limit: 300, windowMs: 10 * MIN },
  admin: { limit: 120, windowMs: 10 * MIN },
  confirm: { limit: 20, windowMs: 10 * MIN },
  remove: { limit: 20, windowMs: 10 * MIN },
  google: { limit: 120, windowMs: 10 * MIN },
} satisfies Record<string, Limit>;

// 送信元IP。Railway などのプロキシが付ける X-Real-IP を優先する
export function clientIp(headers: Headers): string {
  return (
    headers.get("x-real-ip")?.trim() ||
    headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    "unknown"
  );
}

export function limitRequest(req: Request, name: keyof typeof LIMITS) {
  hit(`${name}:${clientIp(req.headers)}`, LIMITS[name]);
}

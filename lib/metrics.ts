// 匿名の利用状況の集計（日別カウンター）。個人・イベントを特定する値は扱わない
// - 記録するのは「日付（日本時間）・指標名・区分」ごとの件数のみ。区分は下の固定の値に限る
// - IPアドレス・端末情報・参照元URL・イベントIDなどは保存しない（区分を判定したら捨てる）
// - プロセス内に貯めて定期的にまとめてDBへ書く（lib/metrics-store.ts）。集計の失敗で本来の処理を止めない
// このファイルは proxy・クライアント共用の部品とテストから使うため server-only にしない

export const PAGE_KINDS = ["landing", "new", "vote", "admin", "privacy", "other"] as const;
export const DEVICES = ["pc", "mobile", "tablet", "other"] as const;
export const INFLOWS = ["search", "sns", "external", "direct", "unknown"] as const;
export const GOOGLE_STEPS = ["auth_start", "auth_success", "auth_denied", "auth_error", "freebusy_ok", "freebusy_error"] as const;
export const CAL_PROVIDERS = ["google", "apple", "outlook", "m365", "ics"] as const;
export const API_LABELS = [
  "events.create",
  "events.get",
  "events.ics",
  "responses.create",
  "responses.get",
  "responses.update",
  "responses.delete",
  "admin.get",
  "admin.confirm",
  "admin.delete",
  "google.auth",
  "google.callback",
  "google.disconnect",
  "google.freebusy",
] as const;
export type ApiLabel = (typeof API_LABELS)[number];
export const LATENCY_BUCKETS = [50, 100, 250, 500, 1000, 2500, 5000] as const; // ms（上限。超えたものは "inf"）
// 収益化: アフィリエイトリンクのID。未実装のため空。追加時はIDをここに足し、表示・クリック時に記録する
export const AFFILIATE_IDS: readonly string[] = [];

// 指標と、取りうる区分
export const METRICS = {
  pv: PAGE_KINDS, // ページ閲覧数（HTMLの読み込みとアプリ内のページ移動。再読み込み用の通信・先読みは除く）
  pv_bot: [""], // 検索エンジン等のクローラーによる閲覧（pv には含めない）
  device: DEVICES, // HTMLの読み込みごとの端末区分
  inflow: INFLOWS, // 外部から最初にHTMLを読み込んだときの流入区分
  event: ["created", "created_drag", "confirmed"], // イベント作成（ドラッグで候補を作ったもの）・日程確定
  vote: ["answered", "drag"], // 参加者が初めて回答した（延べ人数）・ドラッグで一括投票した参加者
  google: GOOGLE_STEPS,
  view: ["vote_confirmed"], // 確定後の投票ページの閲覧
  ui: ["table.vote", "table.admin"], // 一覧表への切り替え（ページ表示ごとに1回）
  cal_add: CAL_PROVIDERS.flatMap((p) => [`vote.${p}`, `admin.${p}`]), // 確定後のカレンダー登録ボタン
  api: API_LABELS.flatMap((l) => ["2xx", "3xx", "4xx", "5xx"].map((c) => `${l}.${c}`)),
  api_ms: API_LABELS.flatMap((l) => [...LATENCY_BUCKETS.map(String), "inf"].map((b) => `${l}.${b}`)),
  api_ms_sum: API_LABELS,
  affiliate_view: AFFILIATE_IDS,
  affiliate_click: AFFILIATE_IDS,
} as const satisfies Record<string, readonly string[]>;
export type Metric = keyof typeof METRICS;

export function isValidMetric(metric: string, dim: string): metric is Metric {
  return Object.hasOwn(METRICS, metric) && (METRICS[metric as Metric] as readonly string[]).includes(dim);
}

// 日本時間の日付（YYYY-MM-DD）
export function jstDay(t = Date.now()): string {
  return new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
}

// プロセス内のバッファ（proxy と API で共有するため globalThis に置く）
const MAX_KEYS = 5000;
type Buffer = Map<string, number>;
const g = globalThis as unknown as { __metricsBuf?: Buffer };
function buf(): Buffer {
  return (g.__metricsBuf ??= new Map());
}

// 件数を加える。不正な指標・区分は無視する（例外を出さない）
export function track(metric: Metric, dim = "", n = 1, now = Date.now()) {
  try {
    if (!isValidMetric(metric, dim) || !Number.isFinite(n) || n <= 0) return;
    const b = buf();
    const key = `${jstDay(now)}|${metric}|${dim}`;
    if (!b.has(key) && b.size >= MAX_KEYS) return;
    b.set(key, (b.get(key) ?? 0) + Math.round(n));
  } catch {}
}

export type Row = { day: string; metric: string; dim: string; value: number };
// バッファを取り出して空にする
export function drain(): Row[] {
  const b = buf();
  const rows = [...b].map(([k, value]) => {
    const [day, metric, dim] = k.split("|");
    return { day, metric, dim, value };
  });
  b.clear();
  return rows;
}
// 書き込みに失敗した分を戻す（上限を超える分は捨てる）
export function restore(rows: Row[]) {
  const b = buf();
  for (const r of rows) {
    const key = `${r.day}|${r.metric}|${r.dim}`;
    if (!b.has(key) && b.size >= MAX_KEYS) continue;
    b.set(key, (b.get(key) ?? 0) + r.value);
  }
}

export function latencyBucket(ms: number): string {
  return String(LATENCY_BUCKETS.find((b) => ms <= b) ?? "inf");
}

export function statusClass(status: number): "2xx" | "3xx" | "4xx" | "5xx" {
  return status >= 500 ? "5xx" : status >= 400 ? "4xx" : status >= 300 ? "3xx" : "2xx";
}

// APIの結果（状態区分・処理時間の分布・合計）
export function recordApi(label: ApiLabel, status: number, ms: number) {
  track("api", `${label}.${statusClass(status)}`);
  track("api_ms", `${label}.${latencyBucket(ms)}`);
  track("api_ms_sum", label, Math.max(1, Math.round(ms)));
}

// --- ページ閲覧の区分（proxy で使う。判定後に元の値は保存しない） ---

export function pageKind(path: string): (typeof PAGE_KINDS)[number] {
  if (path === "/") return "landing";
  if (path === "/new") return "new";
  if (/^\/e\/[0-9A-Za-z]{12}$/.test(path)) return "vote";
  if (path === "/admin" || path.startsWith("/a/")) return "admin";
  if (path === "/privacy") return "privacy";
  return "other";
}

const BOT_RE = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse|monitor|curl|wget|python|node-fetch|undici|^node$/i;
export function isBot(ua: string | null): boolean {
  return !ua || BOT_RE.test(ua);
}

export function deviceClass(ua: string | null): (typeof DEVICES)[number] {
  if (!ua) return "other";
  if (/iPad|Tablet|PlayBook|Silk|Android(?!.*Mobile)/i.test(ua)) return "tablet";
  if (/Mobi|iPhone|iPod|Android.*Mobile|Windows Phone/i.test(ua)) return "mobile";
  if (/Windows NT|Macintosh|X11|Linux x86_64|CrOS/i.test(ua)) return "pc";
  return "other";
}

const SEARCH_RE = /(^|\.)(google\.[a-z.]+|bing\.com|yahoo\.(co\.jp|com)|search\.yahoo\.[a-z.]+|duckduckgo\.com|baidu\.com|yandex\.[a-z.]+|ecosia\.org|naver\.com|search\.brave\.com)$/i;
const SNS_RE = /(^|\.)(t\.co|twitter\.com|x\.com|facebook\.com|fb\.me|instagram\.com|threads\.net|line\.me|linkedin\.com|lnkd\.in|reddit\.com|youtube\.com|youtu\.be|tiktok\.com|discord\.com|slack\.com|bsky\.app|mastodon\.social|note\.com|qiita\.com|zenn\.dev|b\.hatena\.ne\.jp)$/i;
// 参照元（Referer）のホスト名だけで流入区分を決める。自サイト内の移動は null（流入として数えない）
export function inflowClass(referer: string | null, ownHost: string): (typeof INFLOWS)[number] | null {
  if (!referer) return "direct";
  let host: string;
  try {
    host = new URL(referer).hostname;
  } catch {
    return "unknown";
  }
  if (!host) return "unknown";
  if (host === ownHost) return null;
  if (SEARCH_RE.test(host)) return "search";
  if (SNS_RE.test(host)) return "sns";
  return "external";
}

// --- ダッシュボードの集計（DBの行から作る。テスト可能な純粋関数） ---

export type Granularity = "day" | "week" | "month";

// 日付をまとめる単位の先頭（週は月曜始まり）
export function periodKey(day: string, gran: Granularity): string {
  if (gran === "day") return day;
  if (gran === "month") return `${day.slice(0, 7)}-01`;
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}

// 期間内の区切り（データのない区切りも0として並べる）
export function periodKeys(from: string, to: string, gran: Granularity): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    const k = periodKey(d.toISOString().slice(0, 10), gran);
    if (out.at(-1) !== k) out.push(k);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

// ヒストグラムの区間。上限（以下）とラベル。最後は上限なし
export type Bin = { max: number; label: string };
export function histogram(values: number[], bins: Bin[]): { label: string; count: number }[] {
  const out = bins.map((b) => ({ label: b.label, count: 0 }));
  for (const v of values) {
    const i = bins.findIndex((b) => v <= b.max);
    out[i === -1 ? bins.length - 1 : i].count++;
  }
  return out;
}

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

// 処理時間の分布から、指定割合の値の上限（区間の上限で近似）
export function percentileFromBuckets(counts: Record<string, number>, p: number): number | null {
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  if (total === 0) return null;
  let acc = 0;
  for (const b of [...LATENCY_BUCKETS.map(String), "inf"]) {
    acc += counts[b] ?? 0;
    if (acc / total >= p) return b === "inf" ? Infinity : Number(b);
  }
  return Infinity;
}

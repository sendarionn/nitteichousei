import { handle, readJson } from "@/lib/http.ts";
import { CLIENT_METRICS, isValidMetric, track } from "@/lib/metrics.ts";
import { limitKey, limitRequest } from "@/lib/rate-limit.ts";

// 画面操作の利用状況（画面の表示・一覧表への切り替え・カレンダー登録ボタン・アフィリエイトリンク）をまとめて受け取る
// 本文: { e: [[指標, 区分], ...] }（最大20件）。決められた指標・区分のみ件数として加算し、送信元の情報は保存しない
const MAX_METRIC_EVENTS = 20;
const ALLOWED = new Set<string>(CLIENT_METRICS);

export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "metrics");
    limitKey("metricsGlobal", "all");
    const b = (await readJson(req)) as { e?: unknown } | null;
    const list = Array.isArray(b?.e) ? b.e.slice(0, MAX_METRIC_EVENTS) : [];
    for (const item of list) {
      if (!Array.isArray(item) || item.length !== 2) continue;
      const [m, d] = item;
      if (typeof m === "string" && typeof d === "string" && ALLOWED.has(m) && isValidMetric(m, d)) track(m, d);
    }
    return new Response(null, { status: 204 });
  });
}

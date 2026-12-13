import { handle, readJson } from "@/lib/http.ts";
import { isValidMetric, track } from "@/lib/metrics.ts";
import { limitKey, limitRequest } from "@/lib/rate-limit.ts";

// 画面操作の利用状況（一覧表への切り替え・カレンダー登録ボタン・アフィリエイトリンク）を1件ずつ受け取る
// 受け付けるのは決められた指標・区分のみ。値は件数として加算し、送信元の情報は保存しない
const CLIENT_METRICS = new Set(["ui", "cal_add", "affiliate_view", "affiliate_click"]);

export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "metrics");
    limitKey("metricsGlobal", "all");
    const b = (await readJson(req)) as { m?: unknown; d?: unknown } | null;
    const m = typeof b?.m === "string" ? b.m : "";
    const d = typeof b?.d === "string" ? b.d : "";
    if (CLIENT_METRICS.has(m) && isValidMetric(m, d)) track(m, d);
    return new Response(null, { status: 204 });
  });
}

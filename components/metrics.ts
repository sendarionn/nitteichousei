// 画面操作の利用状況を送る（件数のみ。識別子は含めない。失敗しても画面の操作には影響しない）
// 同じ画面での複数の通知は2秒ごと、またはページを離れるときにまとめて1回で送る
type ClientMetric = "google_view" | "ui" | "cal_view" | "cal_used" | "cal_add" | "affiliate_view" | "affiliate_click";

const MAX_BATCH = 20;
let queue: [ClientMetric, string][] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listening = false;

function flush() {
  if (timer) clearTimeout(timer);
  timer = null;
  while (queue.length > 0) {
    const e = queue.splice(0, MAX_BATCH);
    try {
      void fetch("/api/metrics", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ e }),
        keepalive: true,
      }).catch(() => undefined);
    } catch {}
  }
}

export function sendMetric(m: ClientMetric, d: string) {
  if (typeof window === "undefined") return;
  queue.push([m, d]);
  if (!listening) {
    listening = true;
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", () => document.visibilityState === "hidden" && flush());
  }
  if (queue.length >= MAX_BATCH) return flush();
  timer ??= setTimeout(flush, 2000);
}

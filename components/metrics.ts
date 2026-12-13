// 画面操作の利用状況を送る（件数のみ。失敗しても画面の操作には影響しない）
export function sendMetric(m: "ui" | "cal_add" | "affiliate_view" | "affiliate_click", d: string) {
  try {
    void fetch("/api/metrics", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ m, d }),
      keepalive: true,
    }).catch(() => undefined);
  } catch {}
}

// ドラッグによる一括投票を参加者ごとに1回だけ数えるための印（このブラウザのみ。識別子は含めない）
const DRAG_KEY = (eventId: string) => `nc:dragvote:${eventId}`;
export function dragVoteCounted(eventId: string): boolean {
  try {
    return localStorage.getItem(DRAG_KEY(eventId)) === "1";
  } catch {
    return true;
  }
}
export function markDragVoteCounted(eventId: string) {
  try {
    localStorage.setItem(DRAG_KEY(eventId), "1");
  } catch {}
}

// OSの共有メニューにはイベントのURLだけを渡す。
export async function shareUrl(url: string) {
  try {
    const data = { url };
    if (!navigator.share || (navigator.canShare && !navigator.canShare(data))) return "unavailable";
    await navigator.share(data);
    return "shared";
  } catch (error) {
    return error instanceof Error && error.name === "AbortError" ? "cancelled" : "unavailable";
  }
}

// 作成操作の直後に共有を開始し、画面遷移を待たせず結果だけを次の画面へ渡す。
let pending: { url: string; result: ReturnType<typeof shareUrl> } | undefined;

export function shareCreatedEvent(url: string) {
  pending = { url, result: shareUrl(url) };
}

export function takeCreatedShare(url: string) {
  if (pending?.url !== url) return;
  const { result } = pending;
  pending = undefined;
  return result;
}

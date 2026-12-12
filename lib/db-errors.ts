// DBに接続できない・設定が不正なときのエラー。APIは503を返す
export class DbUnavailableError extends Error {}

// 接続の問題（ネットワーク、DBの休止・再起動による切断、接続タイムアウト）だけを DbUnavailableError に変換する
// SQLの実行エラーやアプリ側のエラー（権限なし・確定済みなど）はそのまま返す
export function isConnectionError(e: unknown): boolean {
  const code = (e as { code?: unknown })?.code;
  const message = String((e as { message?: unknown })?.message ?? "");
  if (typeof code === "string" && /^E[A-Z]+$/.test(code)) return true; // ECONNREFUSED, ETIMEDOUT, ECONNRESET など
  if (typeof code === "string" && /^(08|57P0)/.test(code)) return true; // 接続例外・管理者による切断
  return /Connection terminated|timeout exceeded when trying to connect|Client has encountered a connection error/i.test(message);
}

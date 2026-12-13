// 公開URL（オリジン）の決定と、同一オリジンからのリクエストかの判定
// proxy.ts とサーバー処理の双方から使うため、next/headers に依存しない

export class AppUrlError extends Error {}

// APP_URL を検証してオリジン（https://host[:port]）を返す
// - 本番: https のみ。スキームのない値（host のみ）は https として扱う。http・不正な値はエラー
//   ただし localhost・127.0.0.1 は、ローカルでの本番モード検証のため http を許可する
// - 開発: http も可。未設定なら null（呼び出し側でリクエストのホストを使う）
export function parseAppUrl(value: string | undefined, production: boolean): string | null {
  const raw = value?.trim();
  if (!raw) {
    if (production) throw new AppUrlError("APP_URL が設定されていません");
    return null;
  }
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}`;
  let u: URL;
  try {
    u = new URL(withScheme);
  } catch {
    throw new AppUrlError("APP_URL の形式が不正です");
  }
  if (u.username || u.password || (u.pathname !== "/" && u.pathname !== "") || u.search || u.hash) {
    throw new AppUrlError("APP_URL にはオリジン（https://ホスト名）のみを指定してください");
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
  if (u.protocol !== "https:" && (u.protocol !== "http:" || (production && !local))) {
    throw new AppUrlError("APP_URL は https:// で指定してください");
  }
  return u.origin;
}

// 状態を変更するリクエスト（GET・HEAD・OPTIONS 以外）がクロスサイトから送られていないか
// ブラウザは POST 等に Origin を付け、Sec-Fetch-Site も付ける。どちらもない場合はブラウザ以外（CLI等）なので CSRF の対象外
export function isCrossSiteWrite(method: string, headers: Headers, origin: string): boolean {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return false;
  const site = headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return true;
  const o = headers.get("origin");
  if (o && o !== origin) return true;
  return false;
}

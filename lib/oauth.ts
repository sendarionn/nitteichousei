// OAuth の補助（Cookie の属性・PKCE・戻り先の検証）。単体テストのため server-only にしない
import { createHash } from "node:crypto";

// Cookie はGoogle連携APIにだけ送る。削除時も同じ属性を指定しないとブラウザに残る
export const TOKEN_COOKIE_PATH = "/api/google";
export const STATE_COOKIE_PATH = "/api/google/callback";

// アクセストークン: JavaScriptから読めず（HttpOnly）、同一サイトからのリクエストにだけ送る（Strict）
export function tokenCookieOptions(origin: string, maxAge: number) {
  return { httpOnly: true, secure: origin.startsWith("https://"), sameSite: "strict" as const, path: TOKEN_COOKIE_PATH, maxAge };
}

// 認証開始時の state と PKCE の code_verifier。Google からの戻り（クロスサイトのトップレベル遷移）で送られるよう Lax にする
export function stateCookieOptions(origin: string, maxAge: number) {
  return { httpOnly: true, secure: origin.startsWith("https://"), sameSite: "lax" as const, path: STATE_COOKIE_PATH, maxAge };
}

// PKCE（RFC 7636, S256）
export function pkceChallenge(verifier: string): string {
  return createHash("sha256").update(verifier).digest("base64url");
}

export type SavedState = { state: string; verifier: string; returnTo: string };

export function parseSavedState(raw: string | undefined): SavedState | null {
  try {
    const v = JSON.parse(raw ?? "") as Partial<SavedState>;
    if (typeof v.state !== "string" || typeof v.verifier !== "string" || typeof v.returnTo !== "string") return null;
    if (!/^[0-9A-Za-z]{32}$/.test(v.state) || !/^[0-9A-Za-z]{64}$/.test(v.verifier)) return null;
    return { state: v.state, verifier: v.verifier, returnTo: safeReturnTo(v.returnTo) };
  } catch {
    return null;
  }
}

// OAuth後の戻り先。同一オリジンのパス（+クエリ）のみ。制御文字・バックスラッシュ・// で始まる値は / にする
const BASE = "http://return.invalid";
export function safeReturnTo(v: string | null): string {
  if (!v || v.length > 512 || !v.startsWith("/") || /[\\\u0000-\u001f\u007f]/.test(v)) return "/";
  let u: URL;
  try {
    u = new URL(v, BASE);
  } catch {
    return "/";
  }
  if (u.origin !== BASE || u.pathname.startsWith("//")) return "/";
  return u.pathname + u.search;
}

// Cookie を消す Set-Cookie ヘッダー値（同名・別パスの Cookie を1つの応答で消すため直接組み立てる）
export function expiredCookie(name: string, path: string, secure: boolean, sameSite: "Strict" | "Lax"): string {
  return `${name}=; Path=${path}; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=${sameSite}${secure ? "; Secure" : ""}`;
}

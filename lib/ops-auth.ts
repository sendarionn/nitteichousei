import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db } from "./db.ts";
import { appOrigin } from "./origin.ts";
import { hashToken, newSecretToken } from "./tokens.ts";
import { TOKEN_RE } from "./validate.ts";

// 運営者用ダッシュボードの認証
// - パスワードは環境変数 OPS_PASSWORD（16文字以上）。未設定・短い場合はダッシュボードを無効にする（404）
// - ログイン成功時に32文字の乱数トークンを発行し、DBにはハッシュと有効期限のみ保存する（ログアウトで削除）
// - Cookie は HttpOnly・SameSite=Strict、https では Secure と __Host- 接頭辞を付ける
export const OPS_MIN_PASSWORD = 16;
export const OPS_SESSION_HOURS = 8;

export function opsConfigured(): boolean {
  return (process.env.OPS_PASSWORD ?? "").length >= OPS_MIN_PASSWORD;
}

// 長さの違いも含めて比較時間が入力に依存しないよう、ハッシュ同士を比べる
export function passwordMatches(input: string): boolean {
  const expected = process.env.OPS_PASSWORD ?? "";
  if (expected.length < OPS_MIN_PASSWORD) return false;
  const a = createHash("sha256").update(input).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

export async function opsCookieName(): Promise<string> {
  return (await appOrigin()).startsWith("https://") ? "__Host-ops_session" : "ops_session";
}

export async function createOpsSession(): Promise<{ token: string; maxAge: number }> {
  const token = newSecretToken();
  const maxAge = OPS_SESSION_HOURS * 3600;
  const d = await db();
  await d.query(`delete from ops_sessions where expires_at < now()`);
  await d.query(`insert into ops_sessions (token_hash, expires_at) values ($1, now() + make_interval(secs => $2))`, [
    hashToken(token),
    maxAge,
  ]);
  return { token, maxAge };
}

export async function deleteOpsSession(token: string | undefined) {
  if (!token || !TOKEN_RE.test(token)) return;
  await (await db()).query(`delete from ops_sessions where token_hash = $1`, [hashToken(token)]);
}

// リクエストの Cookie が有効なセッションか
export async function isOpsSession(): Promise<boolean> {
  if (!opsConfigured()) return false;
  const token = (await cookies()).get(await opsCookieName())?.value;
  if (!token || !TOKEN_RE.test(token)) return false;
  const rows = await (await db()).query(`select 1 from ops_sessions where token_hash = $1 and expires_at > now()`, [hashToken(token)]);
  return rows.length > 0;
}

export async function opsCookie(value: string, maxAge: number): Promise<string> {
  const secure = (await appOrigin()).startsWith("https://");
  const name = await opsCookieName();
  return [`${name}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAge}`, ...(secure ? ["Secure"] : [])].join("; ");
}

import "server-only";
import { pkceChallenge } from "./oauth.ts";

// Google OAuth 2.0（認可コードフロー）と FreeBusy API
// 予定の名称や説明を取得しないよう、空き時間のみ参照できるスコープを使う
export const GOOGLE_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
export const TOKEN_COOKIE = "g_at";
export const STATE_COOKIE = "g_state";

export function googleConfigured(): boolean {
  return Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function redirectUri(origin: string): string {
  return `${origin}/api/google/callback`;
}

export function authUrl(origin: string, state: string, verifier: string): string {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "online",
    include_granted_scopes: "false",
    prompt: "select_account",
    state,
    code_challenge: pkceChallenge(verifier),
    code_challenge_method: "S256",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

// アクセストークンのみを受け取る（access_type=online のためリフレッシュトークンは発行されず、届いても使わない）
export async function exchangeCode(origin: string, code: string, verifier: string): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
      code_verifier: verifier,
    }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  const j = (await res.json()) as { access_token?: unknown; expires_in?: unknown; scope?: unknown };
  if (typeof j.access_token !== "string" || typeof j.expires_in !== "number") throw new Error("token exchange failed: invalid response");
  // 付与されたスコープが calendar.freebusy 以外を含む場合は使わない
  if (typeof j.scope === "string" && j.scope.split(" ").some((s) => s !== GOOGLE_SCOPE)) {
    await revoke(j.access_token);
    throw new Error("token exchange failed: unexpected scope");
  }
  return { accessToken: j.access_token, expiresIn: Math.min(j.expires_in, 3600) };
}

export class GoogleAuthError extends Error {}

export async function queryFreeBusy(accessToken: string, timeMin: Date, timeMax: Date) {
  const res = await fetch("https://www.googleapis.com/calendar/v3/freeBusy", {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
    body: JSON.stringify({ timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString(), items: [{ id: "primary" }] }),
  });
  if (res.status === 401 || res.status === 403) throw new GoogleAuthError();
  if (!res.ok) throw new Error(`freebusy failed: ${res.status}`);
  const j = (await res.json()) as { calendars?: Record<string, { errors?: unknown[]; busy?: { start: string; end: string }[] }> };
  const primary = j.calendars?.primary;
  // HTTP 200 でもカレンダー単位で取得に失敗することがある。
  if (primary?.errors?.length || !Array.isArray(primary?.busy)) throw new Error("freebusy unavailable");
  return primary.busy;
}

// トークンはURLではなく本文で送る（中継サーバーのログに残さない）
export async function revoke(accessToken: string) {
  await fetch("https://oauth2.googleapis.com/revoke", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ token: accessToken }),
  }).catch(() => undefined);
}


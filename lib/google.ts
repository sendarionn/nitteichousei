import "server-only";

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

export function authUrl(origin: string, state: string): string {
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!,
    redirect_uri: redirectUri(origin),
    response_type: "code",
    scope: GOOGLE_SCOPE,
    access_type: "online",
    include_granted_scopes: "false",
    prompt: "select_account",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${q}`;
}

export async function exchangeCode(origin: string, code: string): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: process.env.GOOGLE_CLIENT_ID!,
      client_secret: process.env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: redirectUri(origin),
      grant_type: "authorization_code",
    }),
  });
  if (!res.ok) throw new Error(`token exchange failed: ${res.status}`);
  const j = (await res.json()) as { access_token: string; expires_in: number };
  return { accessToken: j.access_token, expiresIn: j.expires_in };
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
  const j = (await res.json()) as { calendars?: Record<string, { busy?: { start: string; end: string }[] }> };
  return j.calendars?.primary?.busy ?? [];
}

export async function revoke(accessToken: string) {
  await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(accessToken)}`, { method: "POST" }).catch(
    () => undefined,
  );
}

export function safeReturnTo(v: string | null): string {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") ? v : "/";
}

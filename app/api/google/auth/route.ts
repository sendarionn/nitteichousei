import { cookies } from "next/headers";
import { authUrl, googleConfigured, STATE_COOKIE } from "@/lib/google.ts";
import { handle } from "@/lib/http.ts";
import { safeReturnTo, stateCookieOptions } from "@/lib/oauth.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { randomId } from "@/lib/tokens.ts";
import { track } from "@/lib/metrics.ts";

// 認証開始。state（CSRF対策）と PKCE の code_verifier を HttpOnly Cookie に保存し、Googleの同意画面へ移動する
export function GET(req: Request) {
  return handle(async () => {
    limitRequest(req, "google");
    const returnTo = safeReturnTo(new URL(req.url).searchParams.get("returnTo"));
    const origin = await appOrigin();
    if (!googleConfigured()) return Response.redirect(`${origin}${returnTo}`, 303);
    const state = randomId(32);
    const verifier = randomId(64);
    track("google", "auth_start");
    (await cookies()).set(STATE_COOKIE, JSON.stringify({ state, verifier, returnTo }), stateCookieOptions(origin, 600));
    return Response.redirect(authUrl(origin, state, verifier), 303);
  }, "google.auth");
}

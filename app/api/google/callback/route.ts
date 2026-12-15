import { cookies } from "next/headers";
import { exchangeCode, STATE_COOKIE, TOKEN_COOKIE } from "@/lib/google.ts";
import { handle, safeErrorLabel } from "@/lib/http.ts";
import { parseSavedState, STATE_COOKIE_PATH, stateCookieOptions, tokenCookieOptions } from "@/lib/oauth.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";

function withFlag(path: string, flag: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}google=${flag}`;
}

export function GET(req: Request) {
  return handle(async () => {
    limitRequest(req, "google");
    const url = new URL(req.url);
    const origin = await appOrigin();
    const jar = await cookies();
    const saved = parseSavedState(jar.get(STATE_COOKIE)?.value);
    // state・code_verifier は1回限り。成否にかかわらず消して再利用させない
    jar.set(STATE_COOKIE, "", { ...stateCookieOptions(origin, 0), path: STATE_COOKIE_PATH });
    const returnTo = saved?.returnTo ?? "/";
    const code = url.searchParams.get("code");
    // 認証の拒否・失敗、state 不一致時は元の画面に戻り、手動操作を続けられるようにする
    if (!saved || !code || code.length > 2048 || url.searchParams.get("state") !== saved.state) {
      track("google", "auth_denied");
      return Response.redirect(`${origin}${withFlag(returnTo, "denied")}`, 303);
    }
    try {
      const { accessToken, expiresIn } = await exchangeCode(origin, code, saved.verifier);
      jar.set(TOKEN_COOKIE, accessToken, tokenCookieOptions(origin, Math.max(60, expiresIn - 60)));
      track("google", "auth_success");
      return Response.redirect(`${origin}${withFlag(returnTo, "connected")}`, 303);
    } catch (e) {
      // 認可コード・トークンを含めないよう、種類のみ記録する
      console.error(`[google] callback failed: ${safeErrorLabel(e)}`);
      track("google", "auth_error");
      return Response.redirect(`${origin}${withFlag(returnTo, "error")}`, 303);
    }
  }, "google.callback");
}

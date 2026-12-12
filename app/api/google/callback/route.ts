import { cookies } from "next/headers";
import { exchangeCode, safeReturnTo, STATE_COOKIE, TOKEN_COOKIE } from "@/lib/google.ts";
import { appOrigin } from "@/lib/origin.ts";

function withFlag(path: string, flag: string): string {
  return `${path}${path.includes("?") ? "&" : "?"}google=${flag}`;
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const origin = await appOrigin();
  const jar = await cookies();
  let saved: { state?: string; returnTo?: string } = {};
  try {
    saved = JSON.parse(jar.get(STATE_COOKIE)?.value ?? "{}");
  } catch {}
  jar.delete({ name: STATE_COOKIE, path: "/api/google" });
  const returnTo = safeReturnTo(saved.returnTo ?? null);
  const code = url.searchParams.get("code");
  // 認証の拒否・失敗時は元の画面に戻り、手動操作を続けられるようにする
  if (!code || !saved.state || url.searchParams.get("state") !== saved.state) {
    return Response.redirect(`${origin}${withFlag(returnTo, "denied")}`, 303);
  }
  try {
    const { accessToken, expiresIn } = await exchangeCode(origin, code);
    jar.set(TOKEN_COOKIE, accessToken, {
      httpOnly: true,
      sameSite: "lax",
      secure: origin.startsWith("https://"),
      path: "/",
      maxAge: Math.max(60, expiresIn - 60),
    });
    return Response.redirect(`${origin}${returnTo}`, 303);
  } catch (e) {
    console.error("[google] callback failed", e);
    return Response.redirect(`${origin}${withFlag(returnTo, "error")}`, 303);
  }
}

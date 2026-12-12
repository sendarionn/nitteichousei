import { cookies } from "next/headers";
import { authUrl, googleConfigured, safeReturnTo, STATE_COOKIE } from "@/lib/google.ts";
import { appOrigin } from "@/lib/origin.ts";
import { randomId } from "@/lib/tokens.ts";

export async function GET(req: Request) {
  const returnTo = safeReturnTo(new URL(req.url).searchParams.get("returnTo"));
  const origin = await appOrigin();
  if (!googleConfigured()) return Response.redirect(`${origin}${returnTo}`, 303);
  const state = randomId(32);
  (await cookies()).set(STATE_COOKIE, JSON.stringify({ state, returnTo }), {
    httpOnly: true,
    sameSite: "lax",
    secure: origin.startsWith("https://"),
    path: "/api/google",
    maxAge: 600,
  });
  return Response.redirect(authUrl(origin, state), 303);
}

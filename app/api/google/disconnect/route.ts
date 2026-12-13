import { cookies } from "next/headers";
import { revoke, TOKEN_COOKIE } from "@/lib/google.ts";
import { handle, json } from "@/lib/http.ts";
import { expiredCookie, TOKEN_COOKIE_PATH } from "@/lib/oauth.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

// 連携解除。Cookie を設定時と同じ属性で消し、Google側のトークンも失効させる
// クロスサイトからの送信は proxy.ts で拒否する
export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "google");
    const token = (await cookies()).get(TOKEN_COOKIE)?.value;
    const secure = (await appOrigin()).startsWith("https://");
    if (token) await revoke(token);
    const res = json({ ok: true });
    res.headers.append("Set-Cookie", expiredCookie(TOKEN_COOKIE, TOKEN_COOKIE_PATH, secure, "Strict"));
    // 以前の版で Path=/ に設定した Cookie も消す
    res.headers.append("Set-Cookie", expiredCookie(TOKEN_COOKIE, "/", secure, "Lax"));
    return res;
  }, "google.disconnect");
}

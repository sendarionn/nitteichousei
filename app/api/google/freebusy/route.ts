import { cookies } from "next/headers";
import { GoogleAuthError, queryFreeBusy, TOKEN_COOKIE } from "@/lib/google.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { tokenCookieOptions } from "@/lib/oauth.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitKey, limitRequest } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseBusyRange } from "@/lib/validate.ts";

// 予定のある時間帯のみを、リクエストした本人にだけ返す（保存しない）
// クロスサイトからの送信は proxy.ts で拒否する
export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "google");
    limitKey("googleGlobal", "all");
    const jar = await cookies();
    const token = jar.get(TOKEN_COOKIE)?.value;
    if (!token) return json({ error: "not_connected" }, 401);
    const { min, max } = parseBusyRange(await readJson(req));
    try {
      const busy = await queryFreeBusy(token, min, max);
      track("google", "freebusy_ok");
      return json({ busy });
    } catch (e) {
      track("google", "freebusy_error");
      if (e instanceof GoogleAuthError) {
        jar.set(TOKEN_COOKIE, "", tokenCookieOptions(await appOrigin(), 0));
        return json({ error: "not_connected" }, 401);
      }
      throw e;
    }
  }, "google.freebusy");
}

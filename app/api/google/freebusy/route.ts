import { cookies } from "next/headers";
import { GoogleAuthError, queryFreeBusy, TOKEN_COOKIE } from "@/lib/google.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { InputError } from "@/lib/validate.ts";

const MAX_RANGE_MS = 62 * 24 * 3600_000;

// 予定のある時間帯のみを、リクエストした本人にだけ返す（保存しない）
export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "google");
    const jar = await cookies();
    const token = jar.get(TOKEN_COOKIE)?.value;
    if (!token) return json({ error: "not_connected" }, 401);
    const b = (await readJson(req)) as { timeMin?: string; timeMax?: string };
    const min = new Date(b?.timeMin ?? "");
    const max = new Date(b?.timeMax ?? "");
    if (Number.isNaN(min.getTime()) || Number.isNaN(max.getTime()) || max <= min || max.getTime() - min.getTime() > MAX_RANGE_MS) {
      throw new InputError("期間が不正です");
    }
    try {
      return json({ busy: await queryFreeBusy(token, min, max) });
    } catch (e) {
      if (e instanceof GoogleAuthError) {
        jar.delete(TOKEN_COOKIE);
        return json({ error: "not_connected" }, 401);
      }
      throw e;
    }
  });
}

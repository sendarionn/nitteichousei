import { cookies } from "next/headers";
import { handle, json } from "@/lib/http.ts";
import { deleteOpsSession, opsCookie, opsCookieName } from "@/lib/ops-auth.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

// ログアウト。サーバー側のセッションを削除し、Cookie を消す
export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "opsApi");
    await deleteOpsSession((await cookies()).get(await opsCookieName())?.value);
    const res = json({ ok: true });
    res.headers.append("Set-Cookie", await opsCookie("", 0));
    return res;
  });
}

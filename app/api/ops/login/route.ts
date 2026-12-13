import { handle, json, readJson } from "@/lib/http.ts";
import { createOpsSession, opsConfigured, opsCookie, passwordMatches } from "@/lib/ops-auth.ts";
import { limitKey, limitRequest } from "@/lib/rate-limit.ts";

// 運営者のログイン。試行回数はIPごと・全体で制限する（失敗時も成功時も数える）
export function POST(req: Request) {
  return handle(async () => {
    if (!opsConfigured()) return json({ error: "見つかりません" }, 404);
    limitRequest(req, "opsLogin");
    limitKey("opsLoginGlobal", "all");
    const b = (await readJson(req)) as { password?: unknown } | null;
    const password = typeof b?.password === "string" ? b.password.slice(0, 256) : "";
    if (!passwordMatches(password)) return json({ error: "パスワードが違います" }, 401);
    const { token, maxAge } = await createOpsSession();
    const res = json({ ok: true });
    res.headers.append("Set-Cookie", await opsCookie(token, maxAge));
    return res;
  });
}

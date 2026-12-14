import { resolveLegacyToken } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

// 管理トークンはURLのパスに含めず（アクセスログに残さないため）、ヘッダーで受け取る
const adminTokenOf = (req: Request) => req.headers.get("x-admin-token") ?? "";

export function GET(req: Request) {
  return handle(async () => {
    limitRequest(req, "admin");
    const event = await resolveLegacyToken(adminTokenOf(req));
    if (!event) return json({ error: "見つかりません" }, 404);
    return json(event);
  }, "admin.get");
}

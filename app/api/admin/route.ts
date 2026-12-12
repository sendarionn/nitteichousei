import { deleteEvent, getEventByAdminToken } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";
import { emailEnabled } from "@/lib/mail.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

// 管理トークンはURLのパスに含めず（アクセスログに残さないため）、ヘッダーで受け取る
const adminTokenOf = (req: Request) => req.headers.get("x-admin-token") ?? "";

export function GET(req: Request) {
  return handle(async () => {
    limitRequest(req, "admin");
    const ev = await getEventByAdminToken(adminTokenOf(req));
    if (!ev) return json({ error: "見つかりません" }, 404);
    return json({ ...ev, emailEnabled: emailEnabled() });
  });
}

export function DELETE(req: Request) {
  return handle(async () => {
    limitRequest(req, "remove");
    await deleteEvent(adminTokenOf(req));
    return json({ ok: true });
  });
}

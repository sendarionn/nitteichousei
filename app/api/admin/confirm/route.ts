import { confirmEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseConfirm } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitWrite(req, "confirm");
    const token = req.headers.get("x-admin-token") ?? "";
    await confirmEvent(token, parseConfirm(await readJson(req)));
    track("event", "confirmed");
    return json({ ok: true });
  }, "admin.confirm");
}

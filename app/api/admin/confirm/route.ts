import { confirmEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { InputError } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "confirm");
    const token = req.headers.get("x-admin-token") ?? "";
    const body = (await readJson(req)) as { slotId?: unknown };
    if (typeof body?.slotId !== "string") throw new InputError("確定する日時を選択してください");
    await confirmEvent(token, body.slotId);
    return json({ ok: true });
  });
}

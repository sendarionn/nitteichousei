import { confirmEvent, getPublicEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { notifyConfirmed } from "@/lib/notify.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { InputError } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "confirm");
    const token = req.headers.get("x-admin-token") ?? "";
    const body = (await readJson(req)) as { slotId?: unknown };
    if (typeof body?.slotId !== "string") throw new InputError("確定する日時を選択してください");
    const { eventId, recipients } = await confirmEvent(token, body.slotId);
    const ev = (await getPublicEvent(eventId))!;
    const mail = await notifyConfirmed(ev, await appOrigin(), recipients);
    return json({ ok: true, mail });
  });
}

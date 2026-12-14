import { changeSchedule } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitWrite } from "@/lib/rate-limit.ts";
import { parseSchedule } from "@/lib/validate.ts";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    limitWrite(req, "confirm", { id, limit: "eventSchedule" });
    const { version, slotId } = parseSchedule(await readJson(req));
    await changeSchedule(id, version, slotId);
    return json({ ok: true });
  }, "events.schedule");
}

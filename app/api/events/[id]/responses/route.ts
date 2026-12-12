import { addResponse, getPublicEvent, getSlotIds } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { parseResponse } from "@/lib/validate.ts";

export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!(await getPublicEvent(id))) return json({ error: "見つかりません" }, 404);
    const input = parseResponse(await readJson(req), await getSlotIds(id));
    return json(await addResponse(id, input), 201);
  });
}

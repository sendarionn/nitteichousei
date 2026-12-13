import { addParticipant, getPublicEvent, getSlotIds } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitWrite } from "@/lib/rate-limit.ts";
import { parseParticipant } from "@/lib/validate.ts";

// 参加者の登録。available を省略すると未回答として登録する
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    limitWrite(req, "register", { id, limit: "eventRegister" });
    if (!(await getPublicEvent(id))) return json({ error: "見つかりません" }, 404);
    const input = parseParticipant(await readJson(req), await getSlotIds(id), true);
    return json(await addParticipant(id, input), 201);
  });
}

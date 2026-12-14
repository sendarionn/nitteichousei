import { addParticipant, getSlotIds } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseMeta, parseParticipant, writeVersions } from "@/lib/validate.ts";

// 参加者の登録。available を省略すると未回答として登録する
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    limitWrite(req, "register", { id, limit: "eventRegister" });
    const body = await readJson(req);
    const input = parseParticipant(body, await getSlotIds(id), true);
    const out = await addParticipant(id, input, writeVersions(req).version);
    // 回答付きの登録は、その参加者の初めての回答として数える
    if (input.available) {
      track("vote", "answered");
      if (parseMeta(body).drag) track("vote", "first_drag");
    }
    return json(out, 201);
  }, "responses.create");
}

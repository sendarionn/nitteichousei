import { getOwnResponse, getSlotIds, updateResponse } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { parseResponse } from "@/lib/validate.ts";

type Ctx = { params: Promise<{ id: string; pid: string }> };

// 編集トークンはURLに残らないようヘッダーで受け取る
const tokenOf = (req: Request) => req.headers.get("x-edit-token") ?? "";

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    return json(await getOwnResponse(id, pid, tokenOf(req)));
  });
}

export function PUT(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    const input = parseResponse(await readJson(req), await getSlotIds(id));
    await updateResponse(id, pid, tokenOf(req), input);
    return json({ ok: true });
  });
}

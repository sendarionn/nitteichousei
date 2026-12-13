import { deleteParticipant, getOwnParticipant, getSlotIds, updateParticipant } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitRequest, limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseMeta, parseParticipant } from "@/lib/validate.ts";

type Ctx = { params: Promise<{ id: string; pid: string }> };

// 編集トークンはURLに残らないようヘッダーで受け取る
const tokenOf = (req: Request) => req.headers.get("x-edit-token") ?? "";

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    limitRequest(req, "read");
    const { id, pid } = await ctx.params;
    return json(await getOwnParticipant(id, pid, tokenOf(req)));
  }, "responses.get");
}

// 指定した項目だけを更新する（選択内容の自動保存、名前の変更）
export function PUT(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    limitWrite(req, "update", { id, limit: "eventWrite" });
    const body = await readJson(req);
    const input = parseParticipant(body, await getSlotIds(id), false);
    const { firstAnswer } = await updateParticipant(id, pid, tokenOf(req), input);
    if (firstAnswer) track("vote", "answered");
    // ドラッグの利用は参加者ごとに1回だけ送られる（ブラウザ側で重複を防ぐ）
    if (input.available && parseMeta(body).drag) track("vote", "drag");
    return json({ ok: true });
  }, "responses.update");
}

// 本人による回答の削除
export function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    limitWrite(req, "remove", { id, limit: "eventWrite" });
    await deleteParticipant(id, pid, tokenOf(req));
    return json({ ok: true });
  }, "responses.delete");
}

import { voteToken, setVoteToken } from "@/lib/vote-cookie.ts";
import { deleteParticipant, getOwnParticipant, getSlotIds, updateParticipant } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitRequest, limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseMeta, parseParticipant, writeVersions } from "@/lib/validate.ts";

type Ctx = { params: Promise<{ id: string; pid: string }> };

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    limitRequest(req, "read");
    const { id, pid } = await ctx.params;
    return json(await getOwnParticipant(id, pid, await voteToken()));
  }, "responses.get");
}

// 指定した項目だけを更新する（選択内容の自動保存、名前の変更）
export function PUT(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    limitWrite(req, "update", { id, limit: "eventWrite" });
    const body = await readJson(req);
    const input = parseParticipant(body, await getSlotIds(id), false);
    const { firstAnswer, revision } = await updateParticipant(id, pid, await voteToken(), input, writeVersions(req));
    // 初めての回答だけを数える（編集・再送では数えない）。ドラッグ選択の利用もその初回の回答で判定する
    if (firstAnswer) {
      track("vote", "answered");
      if (parseMeta(body).drag) track("vote", "first_drag");
    }
    return json({ ok: true, revision });
  }, "responses.update");
}

// 本人による回答の削除
export function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const { id, pid } = await ctx.params;
    limitWrite(req, "remove", { id, limit: "eventWrite" });
    await deleteParticipant(id, pid, await voteToken(), writeVersions(req));
    await setVoteToken(id);
    return json({ ok: true });
  }, "responses.delete");
}

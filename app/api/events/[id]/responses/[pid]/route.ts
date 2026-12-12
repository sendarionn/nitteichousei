import { deleteParticipant, getOwnParticipant, getSlotIds, updateParticipant } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { emailEnabled } from "@/lib/mail.ts";
import { limitRequest } from "@/lib/rate-limit.ts";
import { parseParticipant } from "@/lib/validate.ts";

type Ctx = { params: Promise<{ id: string; pid: string }> };

// 編集トークンはURLに残らないようヘッダーで受け取る
const tokenOf = (req: Request) => req.headers.get("x-edit-token") ?? "";

export function GET(req: Request, ctx: Ctx) {
  return handle(async () => {
    limitRequest(req, "read");
    const { id, pid } = await ctx.params;
    return json(await getOwnParticipant(id, pid, tokenOf(req)));
  });
}

// 指定した項目だけを更新する（選択内容の自動保存、名前・メールの変更）
export function PUT(req: Request, ctx: Ctx) {
  return handle(async () => {
    limitRequest(req, "update");
    const { id, pid } = await ctx.params;
    const input = parseParticipant(await readJson(req), await getSlotIds(id), false, emailEnabled());
    await updateParticipant(id, pid, tokenOf(req), input);
    return json({ ok: true });
  });
}

// 本人による回答の削除
export function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    limitRequest(req, "remove");
    const { id, pid } = await ctx.params;
    await deleteParticipant(id, pid, tokenOf(req));
    return json({ ok: true });
  });
}

import { addParticipant, browserResponse, ForbiddenError, getSlotIds } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { setVoteToken, voteToken } from "@/lib/vote-cookie.ts";
import { limitRequest, limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseMeta, parseParticipant, writeVersions } from "@/lib/validate.ts";

// 初回だけ旧ブラウザ保存情報を照合する。URLのフラグメントは使用しない。
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    limitRequest(req, "read");
    if (req.headers.get("x-vote-session") !== "1") throw new ForbiddenError();
    const { id } = await ctx.params;
    const cookie = await voteToken();
    const token = cookie || req.headers.get("x-legacy-edit-token") || "";
    const own = await browserResponse(id, token);
    await setVoteToken(id, cookie || (own ? token : undefined));
    return json({ own });
  }, "responses.get");
}

// 参加者の登録。available を省略すると未回答として登録する
export function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    limitWrite(req, "register", { id, limit: "eventRegister" });
    const body = await readJson(req);
    const input = parseParticipant(body, await getSlotIds(id), true);
    const out = await addParticipant(id, input, writeVersions(req).version, await voteToken());
    // 回答付きの登録は、その参加者の初めての回答として数える
    if (input.available) {
      track("vote", "answered");
      if (parseMeta(body).drag) track("vote", "first_drag");
    }
    return json(out, 201);
  }, "responses.create");
}

import { getPublicEvent } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

// イベント単位の閲覧数の上限は proxy.ts で適用する
export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    limitRequest(req, "read");
    const ev = await getPublicEvent((await ctx.params).id);
    return ev ? json(ev) : json({ error: "見つかりません" }, 404);
  }, "events.get");
}

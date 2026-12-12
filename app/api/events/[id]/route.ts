import { getPublicEvent } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";

export function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const ev = await getPublicEvent((await ctx.params).id);
    return ev ? json(ev) : json({ error: "見つかりません" }, 404);
  });
}

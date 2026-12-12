import { getEventByAdminToken } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";

export function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  return handle(async () => {
    const ev = await getEventByAdminToken((await ctx.params).token);
    return ev ? json(ev) : json({ error: "見つかりません" }, 404);
  });
}

import { icsOf } from "@/lib/confirmed.ts";
import { getPublicEvent } from "@/lib/events.ts";
import { handle, json } from "@/lib/http.ts";
import { appOrigin } from "@/lib/origin.ts";
import { limitRequest } from "@/lib/rate-limit.ts";

export function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    limitRequest(req, "read");
    const ev = await getPublicEvent((await ctx.params).id);
    const ics = ev && ev.status === "confirmed" ? icsOf(ev, await appOrigin()) : null;
    if (!ics) return json({ error: "日程が確定していません" }, 404);
    return new Response(ics, {
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Content-Disposition": `attachment; filename="event-${ev!.id}.ics"`,
        "Cache-Control": "no-store",
      },
    });
  }, "events.ics");
}

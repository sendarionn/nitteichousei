import { createEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitKey, limitWrite } from "@/lib/rate-limit.ts";
import { track } from "@/lib/metrics.ts";
import { parseMeta, parseNewEvent } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitWrite(req, "createEvent");
    const body = await readJson(req);
    const input = parseNewEvent(body);
    // 全体の作成数も制限し、無料枠のDB容量を急激に消費しないようにする（再起動後もDBの件数で確認する）
    limitKey("createEventGlobal", "all");
    const created = await createEvent(input);
    track("event", "created");
    if (parseMeta(body).drag) track("event", "created_drag");
    return json(created, 201);
  }, "events.create");
}

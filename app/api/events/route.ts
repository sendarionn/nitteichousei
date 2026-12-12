import { createEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { hit, LIMITS, limitRequest } from "@/lib/rate-limit.ts";
import { parseNewEvent } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitRequest(req, "createEvent");
    const input = parseNewEvent(await readJson(req));
    // 全体の作成数も制限し、無料枠のDB容量を急激に消費しないようにする
    hit("createEvent:global", LIMITS.createEventGlobal);
    return json(await createEvent(input), 201);
  });
}

import { createEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { limitKey, limitWrite } from "@/lib/rate-limit.ts";
import { parseNewEvent } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    limitWrite(req, "createEvent");
    const input = parseNewEvent(await readJson(req));
    // 全体の作成数も制限し、無料枠のDB容量を急激に消費しないようにする（再起動後もDBの件数で確認する）
    limitKey("createEventGlobal", "all");
    return json(await createEvent(input), 201);
  });
}

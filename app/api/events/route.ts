import { createEvent } from "@/lib/events.ts";
import { handle, json, readJson } from "@/lib/http.ts";
import { parseNewEvent } from "@/lib/validate.ts";

export function POST(req: Request) {
  return handle(async () => {
    const input = parseNewEvent(await readJson(req));
    return json(await createEvent(input), 201);
  });
}

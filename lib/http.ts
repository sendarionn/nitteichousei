import "server-only";
import { ConflictError, ForbiddenError, NotFoundError } from "./events.ts";
import { InputError } from "./validate.ts";

export function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readJson(req: Request): Promise<unknown> {
  try {
    return await req.json();
  } catch {
    throw new InputError("リクエストが不正です");
  }
}

export function handle(fn: () => Promise<Response>): Promise<Response> {
  return fn().catch((e: unknown) => {
    if (e instanceof InputError) return json({ error: e.message }, 400);
    if (e instanceof ForbiddenError) return json({ error: "編集権限がありません" }, 403);
    if (e instanceof NotFoundError) return json({ error: "見つかりません" }, 404);
    if (e instanceof ConflictError) return json({ error: e.message }, 409);
    console.error(e);
    return json({ error: "サーバーエラーが発生しました" }, 500);
  });
}

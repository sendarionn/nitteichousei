import "server-only";
import { DbUnavailableError } from "./db-errors.ts";
import { ConflictError, ForbiddenError, NotFoundError } from "./events.ts";
import { RateLimitError } from "./rate-limit.ts";
import { InputError } from "./validate.ts";

export class PayloadTooLargeError extends Error {}

const MAX_BODY = 32 * 1024;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

export async function readJson(req: Request): Promise<unknown> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > MAX_BODY) throw new PayloadTooLargeError();
  const text = await req.text();
  if (text.length > MAX_BODY) throw new PayloadTooLargeError();
  try {
    return JSON.parse(text);
  } catch {
    throw new InputError("リクエストが不正です");
  }
}

// エラーのログには種類とコードだけを出し、入力値・トークン・メールアドレスを残さない
function logError(e: unknown) {
  const err = e as { name?: string; code?: string; message?: string };
  console.error(`[api] ${err?.name ?? "Error"}${err?.code ? ` code=${err.code}` : ""}: ${String(err?.message ?? "").slice(0, 200)}`);
}

export function handle(fn: () => Promise<Response>): Promise<Response> {
  return Promise.resolve()
    .then(fn)
    .catch((e: unknown) => {
      if (e instanceof InputError) return json({ error: e.message }, 400);
      if (e instanceof ForbiddenError) return json({ error: "編集権限がありません" }, 403);
      if (e instanceof NotFoundError) return json({ error: "見つかりません" }, 404);
      if (e instanceof ConflictError) return json({ error: e.message }, 409);
      if (e instanceof PayloadTooLargeError) return json({ error: "リクエストが大きすぎます" }, 413);
      if (e instanceof RateLimitError)
        return json({ error: "操作が多すぎます。しばらく待ってからやり直してください" }, 429, {
          "Retry-After": String(e.retryAfterSec),
        });
      if (e instanceof DbUnavailableError) return json({ error: "一時的に利用できません。しばらく待ってからやり直してください" }, 503);
      logError(e);
      return json({ error: "サーバーエラーが発生しました" }, 500);
    });
}

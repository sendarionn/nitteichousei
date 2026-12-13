import "server-only";
import { AppUrlError } from "./app-url.ts";
import { DbUnavailableError } from "./db-errors.ts";
import { ConflictError, ForbiddenError, NotFoundError } from "./events.ts";
import { RateLimitError } from "./rate-limit.ts";
import { recordApi, type ApiLabel } from "./metrics.ts";
import { ensureMetricsFlush } from "./metrics-store.ts";
import { InputError } from "./validate.ts";

export class PayloadTooLargeError extends Error {}
export class UnsupportedMediaTypeError extends Error {}

export const MAX_BODY = 32 * 1024;

export function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store", ...headers } });
}

// 本文を読みながらバイト数を数え、上限を超えた時点で読み込みを打ち切る
export async function readBody(req: Request, max = MAX_BODY): Promise<string> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > max) throw new PayloadTooLargeError();
  if (!req.body) return "";
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      await reader.cancel().catch(() => undefined);
      throw new PayloadTooLargeError();
    }
    chunks.push(value);
  }
  const buf = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) {
    buf.set(c, off);
    off += c.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    throw new InputError("リクエストが不正です");
  }
}

// JSON本文を読む。Content-Type が application/json でなければ 415（フォーム送信によるCSRFを防ぐ）
export async function readJson(req: Request): Promise<unknown> {
  const type = req.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (type !== "application/json") throw new UnsupportedMediaTypeError();
  const text = await readBody(req);
  try {
    return JSON.parse(text);
  } catch {
    throw new InputError("リクエストが不正です");
  }
}

// エラーのログには種類とコードだけを出す
// 例外メッセージにはSQLの入力値・接続先などが含まれうるため出力しない
export function safeErrorLabel(e: unknown): string {
  const err = e as { name?: unknown; code?: unknown };
  const name = typeof err?.name === "string" && /^[A-Za-z]{1,40}$/.test(err.name) ? err.name : "Error";
  const code = typeof err?.code === "string" && /^[A-Za-z0-9_]{1,20}$/.test(err.code) ? ` code=${err.code}` : "";
  return `${name}${code}`;
}

function logError(e: unknown) {
  console.error(`[api] ${safeErrorLabel(e)}`);
}

// label を渡したAPIは、結果の状態区分と処理時間を利用状況として記録する（記録の失敗は応答に影響しない）
export function handle(fn: () => Promise<Response>, label?: ApiLabel): Promise<Response> {
  const t0 = performance.now();
  ensureMetricsFlush();
  return Promise.resolve()
    .then(fn)
    .catch((e: unknown) => {
      if (e instanceof InputError) return json({ error: e.message }, 400);
      if (e instanceof ForbiddenError) return json({ error: "編集権限がありません" }, 403);
      if (e instanceof NotFoundError) return json({ error: "見つかりません" }, 404);
      if (e instanceof ConflictError) return json({ error: e.message }, 409);
      if (e instanceof PayloadTooLargeError) return json({ error: "リクエストが大きすぎます" }, 413);
      if (e instanceof UnsupportedMediaTypeError) return json({ error: "Content-Type は application/json にしてください" }, 415);
      if (e instanceof RateLimitError)
        return json({ error: "操作が多すぎます。しばらく待ってからやり直してください" }, 429, {
          "Retry-After": String(e.retryAfterSec),
        });
      if (e instanceof DbUnavailableError) return json({ error: "一時的に利用できません。しばらく待ってからやり直してください" }, 503);
      if (e instanceof AppUrlError) {
        console.error(`[config] ${e.message}`);
        return json({ error: "一時的に利用できません。しばらく待ってからやり直してください" }, 503);
      }
      logError(e);
      return json({ error: "サーバーエラーが発生しました" }, 500);
    })
    .then((res) => {
      if (label) recordApi(label, res.status, performance.now() - t0);
      return res;
    });
}

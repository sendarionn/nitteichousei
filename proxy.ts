import { NextResponse, type NextRequest } from "next/server";
import { AppUrlError, isCrossSiteWrite, parseAppUrl } from "./lib/app-url.ts";
import { clientIp, hit, LIMITS, RateLimitError } from "./lib/rate-limit.ts";

// すべてのページ・APIの前段で行う共通の防御
// 1. 回数制限（IPごと・サービス全体・イベントごとの閲覧）。ページ表示からAPIの制限を迂回させない
// 2. API への状態変更リクエストがクロスサイトから来たら拒否（CSRF）
// 3. ページに nonce 付きの Content-Security-Policy を付ける
// 4. 本番（https）では HSTS を付ける

const EVENT_READ_RE = /^\/(?:e|api\/events)\/([0-9A-Za-z]{12})(?:\/ics)?$/;

function csp(nonce: string, dev: boolean, https: boolean): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    // 開発時は Next.js がスタイルを <style> で差し込むため許可する。style 属性（カレンダーの配置）は全環境で許可
    `style-src 'self' ${dev ? "'unsafe-inline'" : `'nonce-${nonce}'`}`,
    "style-src-attr 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(https ? ["upgrade-insecure-requests"] : []),
  ].join("; ");
}

function tooMany(api: boolean, retryAfter: number) {
  const headers = { "Retry-After": String(retryAfter), "Cache-Control": "no-store" };
  return api
    ? NextResponse.json({ error: "操作が多すぎます。しばらく待ってからやり直してください" }, { status: 429, headers })
    : new NextResponse("アクセスが多すぎます。しばらく待ってからやり直してください", {
        status: 429,
        headers: { ...headers, "Content-Type": "text/plain; charset=utf-8" },
      });
}

export function proxy(req: NextRequest) {
  const production = process.env.NODE_ENV === "production";
  const path = req.nextUrl.pathname;
  const api = path.startsWith("/api/");

  let origin: string;
  try {
    // 開発時のみ、APP_URL がなければリクエストのオリジンを使う
    origin = parseAppUrl(process.env.APP_URL, production) ?? req.nextUrl.origin;
  } catch (e) {
    console.error(`[config] ${e instanceof AppUrlError ? e.message : "APP_URL の確認に失敗しました"}`);
    return new NextResponse("一時的に利用できません", { status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  }

  try {
    hit(`request:${clientIp(req.headers, production)}`, LIMITS.request);
    hit("requestGlobal:all", LIMITS.requestGlobal);
    const m = req.method === "GET" ? path.match(EVENT_READ_RE) : null;
    if (m) hit(`eventRead:${m[1]}`, LIMITS.eventRead);
  } catch (e) {
    if (e instanceof RateLimitError) return tooMany(api, e.retryAfterSec);
    throw e;
  }

  if (api && isCrossSiteWrite(req.method, req.headers, origin)) {
    return NextResponse.json({ error: "このリクエストは受け付けられません" }, { status: 403, headers: { "Cache-Control": "no-store" } });
  }

  const https = origin.startsWith("https://");
  let res: NextResponse;
  if (api) {
    res = NextResponse.next();
  } else {
    const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
    const policy = csp(nonce, !production, https);
    const headers = new Headers(req.headers);
    headers.set("x-nonce", nonce);
    headers.set("Content-Security-Policy", policy);
    res = NextResponse.next({ request: { headers } });
    res.headers.set("Content-Security-Policy", policy);
  }
  if (production && https) res.headers.set("Strict-Transport-Security", "max-age=31536000");
  return res;
}

export const config = {
  // 静的ファイルは対象外（CSP・回数制限の対象はページとAPI）
  matcher: ["/((?!_next/static|_next/image|icon.svg|favicon.ico|robots.txt).*)"],
};

import assert from "node:assert/strict";
import { test } from "node:test";
import { AppUrlError, isCrossSiteWrite, parseAppUrl } from "../lib/app-url.ts";
import { secureDbUrl } from "../lib/db-url.ts";
import { expiredCookie, parseSavedState, pkceChallenge, safeReturnTo, stateCookieOptions, tokenCookieOptions } from "../lib/oauth.ts";
import { InputError, MAX_FUTURE_MS, parseBusyRange, parseConfirm, parseIsoDate, parseNewEvent, parseParticipant } from "../lib/validate.ts";

test("APP_URL: 本番は https のみ。ホスト名のみは https として扱い、ヘッダーからは決めない", () => {
  assert.equal(parseAppUrl("https://example.com", true), "https://example.com");
  assert.equal(parseAppUrl("https://example.com/", true), "https://example.com");
  assert.equal(parseAppUrl("example.up.railway.app", true), "https://example.up.railway.app");
  assert.throws(() => parseAppUrl("http://example.com", true), AppUrlError);
  assert.throws(() => parseAppUrl(undefined, true), AppUrlError);
  assert.throws(() => parseAppUrl("", true), AppUrlError);
  assert.throws(() => parseAppUrl("https://example.com/path", true), AppUrlError);
  assert.throws(() => parseAppUrl("https://user:pass@example.com", true), AppUrlError);
  assert.throws(() => parseAppUrl("javascript:alert(1)", true), AppUrlError);
  assert.equal(parseAppUrl("http://localhost:3000", false), "http://localhost:3000");
  assert.equal(parseAppUrl("http://127.0.0.1:3200", true), "http://127.0.0.1:3200"); // ローカルでの本番モード検証
  assert.throws(() => parseAppUrl("http://127.0.0.1.evil.example", true), AppUrlError);
  assert.equal(parseAppUrl(undefined, false), null);
});

test("CSRF: クロスサイトからの状態変更を拒否し、同一オリジン・ブラウザ以外は通す", () => {
  const o = "https://app.example";
  const h = (x: Record<string, string>) => new Headers(x);
  assert.equal(isCrossSiteWrite("POST", h({ origin: "https://evil.example" }), o), true);
  assert.equal(isCrossSiteWrite("POST", h({ origin: "null" }), o), true);
  assert.equal(isCrossSiteWrite("DELETE", h({ "sec-fetch-site": "cross-site" }), o), true);
  assert.equal(isCrossSiteWrite("PUT", h({ "sec-fetch-site": "same-site", origin: "https://sub.app.example" }), o), true);
  assert.equal(isCrossSiteWrite("POST", h({ origin: o, "sec-fetch-site": "same-origin" }), o), false);
  assert.equal(isCrossSiteWrite("POST", h({}), o), false); // curl 等
  assert.equal(isCrossSiteWrite("GET", h({ origin: "https://evil.example" }), o), false);
});

test("OAuth の戻り先は同一オリジンのパスのみ", () => {
  assert.equal(safeReturnTo("/e/abc?x=1"), "/e/abc?x=1");
  assert.equal(safeReturnTo("/"), "/");
  for (const bad of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "/\t/evil.example", "/\n/evil.example", "\\\\evil", "javascript:alert(1)", "/a#x\u0000", "/".padEnd(600, "a")]) {
    assert.equal(safeReturnTo(bad), "/", String(bad));
  }
  assert.equal(safeReturnTo("/e/x#frag"), "/e/x"); // フラグメントは引き継がない
  assert.equal(safeReturnTo("/./..//evil.example"), "/"); // 正規化後に // で始まるパス
});

test("PKCE: S256（RFC 7636 付録Bの例）と、保存した state の検証", () => {
  assert.equal(pkceChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"), "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
  const ok = { state: "a".repeat(32), verifier: "b".repeat(64), returnTo: "/e/x" };
  assert.deepEqual(parseSavedState(JSON.stringify(ok)), ok);
  assert.deepEqual(parseSavedState(JSON.stringify({ ...ok, returnTo: "//evil" })), { ...ok, returnTo: "/" });
  assert.equal(parseSavedState(JSON.stringify({ state: ok.state, returnTo: "/" })), null); // 旧形式（verifier なし）
  assert.equal(parseSavedState(JSON.stringify({ ...ok, verifier: "short" })), null);
  assert.equal(parseSavedState("not json"), null);
  assert.equal(parseSavedState(undefined), null);
});

test("Cookie の属性: HttpOnly・Secure（https）・SameSite・連携APIのパスに限定", () => {
  assert.deepEqual(tokenCookieOptions("https://a", 100), { httpOnly: true, secure: true, sameSite: "strict", path: "/api/google", maxAge: 100 });
  assert.deepEqual(stateCookieOptions("https://a", 600), { httpOnly: true, secure: true, sameSite: "lax", path: "/api/google/callback", maxAge: 600 });
  assert.equal(tokenCookieOptions("http://localhost:3000", 1).secure, false);
  assert.equal(expiredCookie("g_at", "/api/google", true, "Strict"), "g_at=; Path=/api/google; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Strict; Secure");
});

test("本番のDB接続は証明書検証を必須にする", () => {
  const u = (s: string) => new URL(s);
  assert.equal(secureDbUrl(u("postgresql://u:p@db.example/x?sslmode=require"), true).searchParams.get("sslmode"), "verify-full");
  assert.equal(secureDbUrl(u("postgresql://u:p@db.example/x"), true).searchParams.get("sslmode"), "verify-full");
  assert.throws(() => secureDbUrl(u("postgresql://u:p@db.example/x?sslmode=disable"), true));
  assert.throws(() => secureDbUrl(u("postgresql://u:p@db.example/x?sslmode=no-verify"), true));
  assert.throws(() => secureDbUrl(u("postgresql://u:p@db.example/x?uselibpqcompat=true&sslmode=require"), true));
  // ローカルの検証用接続と開発時はそのまま
  assert.equal(secureDbUrl(u("postgresql://u:p@127.0.0.1:5432/x?sslmode=disable"), true).searchParams.get("sslmode"), "disable");
  assert.equal(secureDbUrl(u("postgresql://u:p@db.example/x?sslmode=disable"), false).searchParams.get("sslmode"), "disable");
});

test("入力検証: 本文の型・ISO日時・1年先までの上限", () => {
  const now = new Date("2026-12-13T00:00:00Z");
  const base = { title: "t", durationMinutes: 60, timezone: "Asia/Tokyo", starts: ["2026-12-15T01:00:00.000Z"] };
  assert.equal(parseNewEvent(base, now).starts.length, 1);
  for (const body of [null, [], "x", 1, true]) assert.throws(() => parseNewEvent(body, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, durationMinutes: "60" }, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, title: 1 }, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, title: ["a"] }, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, starts: "2026-12-15T01:00:00Z" }, now), InputError);
  for (const s of ["2026", "Dec 15 2026", "2026-12-15", "2026-12-15T01:00:00", "2026-13-15T01:00:00Z", 1765760400000, null])
    assert.throws(() => parseNewEvent({ ...base, starts: [s] }, now), InputError, String(s));
  const limit = new Date(now.getTime() + MAX_FUTURE_MS).toISOString();
  assert.equal(parseNewEvent({ ...base, starts: [limit] }, now).starts.length, 1);
  assert.throws(() => parseNewEvent({ ...base, starts: [new Date(now.getTime() + MAX_FUTURE_MS + 60_000).toISOString()] }, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, starts: ["9999-12-31T00:00:00Z"] }, now), InputError);
  assert.throws(() => parseNewEvent({ ...base, timezone: "Asia/Tokyo'; drop table events;--" }, now), InputError);

  assert.throws(() => parseParticipant([], ["s1"], true), InputError);
  assert.throws(() => parseParticipant({ name: { x: 1 } }, ["s1"], true), InputError);
  assert.throws(() => parseParticipant({ name: "a", available: "s1" }, ["s1"], true), InputError);
  assert.throws(() => parseParticipant({ name: "a", available: Array(101).fill("s1") }, ["s1"], true), InputError); // 候補数の上限を超える配列
  assert.throws(() => parseParticipant({ name: "a", available: [1] }, ["s1"], true), InputError);

  assert.equal(parseIsoDate("2026-12-15T01:00:00+09:00")?.toISOString(), "2026-12-14T16:00:00.000Z");
  assert.throws(() => parseBusyRange({ timeMin: "2026-12-01T00:00:00Z", timeMax: "2027-03-01T00:00:00Z" }), InputError);
  assert.throws(() => parseBusyRange({ timeMin: "x", timeMax: "2026-12-02T00:00:00Z" }), InputError);
  assert.equal(parseConfirm({ slotId: "AbCdEfGhIjKlMnOp" }), "AbCdEfGhIjKlMnOp");
  for (const b of [{ slotId: "x' or 1=1--" }, { slotId: 1 }, {}, []]) assert.throws(() => parseConfirm(b), InputError);
});

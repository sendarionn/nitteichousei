import assert from "node:assert/strict";
import { test } from "node:test";
import { bucketCount, clientIp, hit, limitWrite, RateLimitError, resetRateLimits } from "../lib/rate-limit.ts";

test("上限を超えると RateLimitError、ウィンドウ経過後に復帰", () => {
  resetRateLimits();
  const lim = { limit: 2, windowMs: 1000 };
  hit("k", lim, 0);
  hit("k", lim, 10);
  assert.throws(() => hit("k", lim, 20), (e: unknown) => e instanceof RateLimitError && e.retryAfterSec === 1);
  hit("other", lim, 20);
  hit("k", lim, 1000);
});

test("送信元IP: 本番は X-Real-IP のみ。X-Forwarded-For は使わない", () => {
  assert.equal(clientIp(new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" }), true), "1.1.1.1");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "3.3.3.3, 10.0.0.1" }), true), "unknown");
  assert.equal(clientIp(new Headers({ "x-real-ip": "2001:db8::1" }), true), "2001:db8::1");
  // IPとして不正な値はキーに使わない（任意の文字列でカウンターを分けさせない）
  assert.equal(clientIp(new Headers({ "x-real-ip": "evil<script>" }), true), "unknown");
  assert.equal(clientIp(new Headers({ "x-real-ip": "1".repeat(100) }), true), "unknown");
  assert.equal(clientIp(new Headers(), false), "local");
});

test("IPを変えてもイベント単位・全体の上限は共有される", () => {
  resetRateLimits();
  const req = (ip: string) => new Request("http://x/", { headers: { "x-real-ip": ip } });
  const id = "AbCdEfGhIjKl";
  let blocked = 0;
  for (let i = 0; i < 150; i++) {
    try {
      limitWrite(req(`10.0.${Math.floor(i / 250)}.${i % 250}`), "register", { id, limit: "eventRegister" });
    } catch (e) {
      if (e instanceof RateLimitError) blocked++;
    }
  }
  assert.equal(blocked, 50); // eventRegister は 100件/10分
});

test("カウンター数に上限があり、詐称IPを大量に使われてもメモリを使い切らない", () => {
  resetRateLimits();
  const lim = { limit: 10, windowMs: 60_000 };
  let blocked = 0;
  for (let i = 0; i < 20_100; i++) {
    try {
      hit(`ip:${i}`, lim, 0);
    } catch {
      blocked++;
    }
  }
  assert.equal(bucketCount(), 20_000);
  assert.equal(blocked, 100);
  // 期限切れのカウンターは掃除され、新しいキーを受け付ける
  hit("ip:new", lim, 60_001);
  assert.ok(bucketCount() <= 20_000);
  resetRateLimits();
});

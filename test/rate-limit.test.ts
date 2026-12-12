import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIp, hit, RateLimitError, resetRateLimits } from "../lib/rate-limit.ts";

test("上限を超えると RateLimitError、ウィンドウ経過後に復帰", () => {
  resetRateLimits();
  const lim = { limit: 2, windowMs: 1000 };
  hit("k", lim, 0);
  hit("k", lim, 10);
  assert.throws(() => hit("k", lim, 20), (e: unknown) => e instanceof RateLimitError && e.retryAfterSec === 1);
  hit("other", lim, 20);
  hit("k", lim, 1000);
});

test("送信元IPは X-Real-IP を優先", () => {
  assert.equal(clientIp(new Headers({ "x-real-ip": "1.1.1.1", "x-forwarded-for": "2.2.2.2" })), "1.1.1.1");
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "3.3.3.3, 10.0.0.1" })), "3.3.3.3");
  assert.equal(clientIp(new Headers()), "unknown");
});

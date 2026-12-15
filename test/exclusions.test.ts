import assert from "node:assert/strict";
import { test } from "node:test";
import { excluded, hitsExcluded } from "../lib/exclusions.ts";

test("平日・週末・祝日と振替休日を区別する", () => {
  const day = (d: number) => ({ y: 2026, m: 5, d });
  assert.equal(excluded(day(1), ["平日"]), true);
  assert.equal(excluded(day(2), ["土日"]), true);
  assert.equal(excluded(day(3), ["祝日"]), true);
  assert.equal(excluded(day(3), ["土日"]), true);
  assert.equal(excluded(day(6), ["平日"]), false);
  assert.equal(excluded(day(6), ["土日", "祝日"]), true);
  assert.equal(excluded(day(6), []), false);
});

test("イベントの現地日付で日またぎと0分の候補を判定する", () => {
  const midnight = Date.parse("2027-01-01T00:00:00+09:00");
  const tz = "Asia/Tokyo";
  assert.equal(hitsExcluded(midnight - 1800000, midnight, tz, ["祝日"]), false);
  assert.equal(hitsExcluded(midnight - 1800000, midnight + 1800000, tz, ["祝日"]), true);
  assert.equal(hitsExcluded(midnight, midnight, tz, ["祝日"]), true);
  assert.equal(hitsExcluded(midnight, midnight, "UTC", ["祝日"]), false);
});

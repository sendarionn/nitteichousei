import assert from "node:assert/strict";
import { test } from "node:test";
import { addDays, civilOf, formatPreviewDays, formatRange, formatRangeLong, zonedToUtc } from "../lib/time.ts";

test("zonedToUtc: Asia/Tokyo", () => {
  assert.equal(zonedToUtc({ y: 2026, m: 12, d: 15 }, 10, 0, "Asia/Tokyo").toISOString(), "2026-12-15T01:00:00.000Z");
});

test("zonedToUtc: 夏時間の前後（America/New_York）", () => {
  assert.equal(zonedToUtc({ y: 2026, m: 7, d: 1 }, 9, 0, "America/New_York").toISOString(), "2026-07-01T13:00:00.000Z");
  assert.equal(zonedToUtc({ y: 2026, m: 12, d: 1 }, 9, 0, "America/New_York").toISOString(), "2026-12-01T14:00:00.000Z");
});

test("civilOf: 日付境界", () => {
  assert.deepEqual(civilOf(new Date("2026-12-14T15:30:00Z"), "Asia/Tokyo"), { y: 2026, m: 12, d: 15 });
  assert.deepEqual(addDays({ y: 2026, m: 12, d: 31 }, 1), { y: 2027, m: 1, d: 1 });
});

test("formatRange", () => {
  const s = new Date("2026-12-15T01:00:00Z");
  const e = new Date("2026-12-15T02:30:00Z");
  assert.equal(formatRange(s, e, "Asia/Tokyo"), "12/15(火) 10:00–11:30");
  assert.equal(formatRangeLong(s, e, "Asia/Tokyo"), "2026年12月15日(火) 10:00–11:30");
});

test("点の予定は開始時刻だけを表示する", () => {
  const at = new Date("2026-12-15T01:00:00Z");
  assert.equal(formatRange(at, at, "Asia/Tokyo"), "12/15(火) 10:00");
});

test("共有プレビューは現地日ごとにまとめ、6日目から省略する", () => {
  const slots = [0, 1, 2, 3, 4, 5].map((n) => ({ start: `2026-12-${14 + n}T16:00:00Z` }));
  slots.splice(1, 0, { start: "2026-12-15T02:00:00Z" });
  const five = "12/15(火)、12/16(水)、12/17(木)、12/18(金)、12/19(土)";
  assert.equal(formatPreviewDays(slots.slice(0, 6), "Asia/Tokyo"), five);
  assert.equal(formatPreviewDays(slots, "Asia/Tokyo"), five + "…");
});

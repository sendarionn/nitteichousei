import assert from "node:assert/strict";
import { test } from "node:test";
import { alignIndex, monthGrid, startOfWeek } from "../lib/calendar-nav.ts";
import { civilKey } from "../lib/time.ts";

test("週の初日は月曜", () => {
  assert.deepEqual(startOfWeek({ y: 2026, m: 12, d: 13 }), { y: 2026, m: 12, d: 7 }); // 日曜
  assert.deepEqual(startOfWeek({ y: 2026, m: 12, d: 14 }), { y: 2026, m: 12, d: 14 }); // 月曜
  assert.deepEqual(startOfWeek({ y: 2027, m: 1, d: 1 }), { y: 2026, m: 12, d: 28 }); // 年をまたぐ
});

test("月間表示: 1日を含む週の月曜から42日", () => {
  const g = monthGrid(2027, 2);
  assert.equal(g.length, 42);
  assert.equal(civilKey(g[0]), "2027-02-01"); // 2027/2/1 は月曜
  assert.equal(civilKey(g[41]), "2027-03-14");
  const d = monthGrid(2026, 12);
  assert.equal(civilKey(d[0]), "2026-11-30");
  assert.ok(d.some((c) => civilKey(c) === "2026-12-31"));
});

test("表示の先頭: 広い画面は週の先頭、狭い画面は日単位、負は0", () => {
  assert.equal(alignIndex(0, 7), 0);
  assert.equal(alignIndex(6, 7), 0);
  assert.equal(alignIndex(7, 7), 7);
  assert.equal(alignIndex(20, 7), 14);
  assert.equal(alignIndex(20, 1), 20);
  assert.equal(alignIndex(-3, 7), 0);
});

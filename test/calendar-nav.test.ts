import assert from "node:assert/strict";
import { test } from "node:test";
import { alignIndex, offscreenCandidates, guardCalendarClick, monthGrid, shiftMonth, startOfWeek } from "../lib/calendar-nav.ts";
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

test("月の移動: 1か月ずつ、年をまたぐ", () => {
  assert.deepEqual(shiftMonth(2026, 11, 1), { y: 2026, m: 12 });
  assert.deepEqual(shiftMonth(2026, 12, 1), { y: 2027, m: 1 });
  assert.deepEqual(shiftMonth(2027, 1, -1), { y: 2026, m: 12 });
  assert.deepEqual(shiftMonth(2027, 2, -1), { y: 2027, m: 1 });
});

test("表示の先頭: 広い画面は週の先頭、狭い画面は日単位、負は0", () => {
  assert.equal(alignIndex(0, 7), 0);
  assert.equal(alignIndex(6, 7), 0);
  assert.equal(alignIndex(7, 7), 7);
  assert.equal(alignIndex(20, 7), 14);
  assert.equal(alignIndex(20, 1), 20);
  assert.equal(alignIndex(-3, 7), 0);
});

test("日付選択の後のクリック: 開いている間と、日付を押した操作に続く連続クリックは候補の操作にしない", () => {
  // 開いている間（外側を押して閉じる操作を含む）
  assert.deepEqual(guardCalendarClick({ pickerOpen: true, afterPick: false }, 1), { block: true, afterPick: false });
  assert.deepEqual(guardCalendarClick({ pickerOpen: true, afterPick: false }, 0), { block: true, afterPick: false });
  // 日付をダブルクリック・ダブルタップ: 2回目以降は閉じた日付選択の背後の枠に当たる
  let g = { pickerOpen: false, afterPick: true };
  let r = guardCalendarClick(g, 2);
  assert.deepEqual(r, { block: true, afterPick: true });
  r = guardCalendarClick({ ...g, afterPick: r.afterPick }, 3);
  assert.equal(r.block, true);
  // 連続クリックが途切れた後の通常のクリック・キーボード操作は候補の操作として扱う
  r = guardCalendarClick({ ...g, afterPick: r.afterPick }, 1);
  assert.deepEqual(r, { block: false, afterPick: false });
  assert.deepEqual(guardCalendarClick({ pickerOpen: false, afterPick: true }, 0), { block: false, afterPick: false });
  // 日付選択と無関係なダブルクリックは扱う
  g = { pickerOpen: false, afterPick: false };
  assert.deepEqual(guardCalendarClick(g, 2), { block: false, afterPick: false });
});

test("画面外の候補は方向ごとにまとめ、最も近い枠へ案内する", () => {
  const view = { left: 100, right: 400, top: 200, bottom: 600 };
  const box = (left: number, top: number) => ({ left, right: left + 100, top, bottom: top + 40 });
  const near = box(400, 320);
  const groups = offscreenCandidates([
    box(0, 100), box(600, 320), near, box(200, 160), box(200, 600),
    box(350, 300), box(100, 180), box(200, 590),
  ], view);
  assert.equal(groups.size, 4);
  assert.equal(groups.get("right")?.target, near);
  assert.equal(groups.get("right")?.count, 2);
  for (const d of ["left", "up", "down"] as const) assert.equal(groups.get(d)?.count, 1);
  assert.equal(offscreenCandidates([box(100, 230)], view).size, 0);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { busyCheckRanges, candidateRange, isBusy } from "../components/candidateRange.ts";

test("点の予定も取得期間に含め、予定の終了時刻は空きとして扱う", () => {
  const start = "2026-12-15T01:00:00Z";
  const end = "2026-12-15T02:00:00Z";
  const point = { id: "point", start, end: start };
  const range = candidateRange([point])!;
  assert.ok(range.min < range.max);
  assert.ok(isBusy(point, [{ start, end }]));
  assert.ok(!isBusy({ ...point, start: end, end }, [{ start, end }]));
});

test("離れた候補を62日以内に分け、最後の0分の候補も含める", () => {
  const day = 86400000;
  assert.deepEqual(busyCheckRanges([62 * day, 0, day], (t) => t), [
    { from: 0, to: day + 60000 },
    { from: 62 * day, to: 62 * day + 60000 },
  ]);
});

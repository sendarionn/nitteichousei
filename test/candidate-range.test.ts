import assert from "node:assert/strict";
import { test } from "node:test";
import { candidateRange, isBusy } from "../components/candidateRange.ts";

test("点の予定も取得期間に含め、予定の終了時刻は空きとして扱う", () => {
  const start = "2026-12-15T01:00:00Z";
  const end = "2026-12-15T02:00:00Z";
  const point = { id: "point", start, end: start };
  const range = candidateRange([point])!;
  assert.ok(range.min < range.max);
  assert.ok(isBusy(point, [{ start, end }]));
  assert.ok(!isBusy({ ...point, start: end, end }, [{ start, end }]));
});

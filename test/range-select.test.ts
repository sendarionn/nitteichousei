import assert from "node:assert/strict";
import { test } from "node:test";
import {
  heatLevel,
  intersectsRange,
  normalizeRect,
  planAdd,
  rangeWindows,
  rectToRange,
  startsInRange,
} from "../lib/range-select.ts";

const TZ = "Asia/Tokyo";
const mon = { y: 2026, m: 12, d: 14 };
const iso = (ts: number[]) => ts.map((t) => new Date(t).toISOString());
// 枠番号: 9:00 は 18、12:30 は 25
const slot = (h: number, m = 0) => (h * 60 + m) / 30;

test("範囲: 向きによらず同じ矩形になる", () => {
  const a = { d: 3, s: slot(12, 30) };
  const b = { d: 1, s: slot(9) };
  assert.deepEqual(normalizeRect(a, b), normalizeRect(b, a));
  assert.deepEqual(normalizeRect(a, b), { d0: 1, d1: 3, s0: 18, s1: 25 });
  assert.deepEqual(normalizeRect({ d: 1, s: 25 }, { d: 3, s: 18 }), normalizeRect({ d: 3, s: 25 }, { d: 1, s: 18 }));
});

test("候補の生成: 60分で 9:00〜13:00 は 9・10・11・12時開始の4件", () => {
  const r = rectToRange(normalizeRect({ d: 0, s: slot(9) }, { d: 0, s: slot(12, 30) }), mon);
  assert.deepEqual(r, { fromDay: mon, toDay: mon, fromMin: 540, toMin: 780 });
  assert.deepEqual(iso(startsInRange(r, 60, TZ)), [
    "2026-12-14T00:00:00.000Z",
    "2026-12-14T01:00:00.000Z",
    "2026-12-14T02:00:00.000Z",
    "2026-12-14T03:00:00.000Z",
  ]);
});

test("候補の生成: 30分・90分、端数は切り捨て", () => {
  const r = rectToRange(normalizeRect({ d: 0, s: slot(9) }, { d: 0, s: slot(12, 30) }), mon); // 9:00〜13:00（4時間）
  assert.equal(startsInRange(r, 30, TZ).length, 8);
  // 90分: 9:00・10:30 の2件（12:00〜13:00 の60分は切り捨て）
  assert.deepEqual(iso(startsInRange(r, 90, TZ)), ["2026-12-14T00:00:00.000Z", "2026-12-14T01:30:00.000Z"]);
  // 所要時間より短い範囲からは生成しない
  const short = rectToRange(normalizeRect({ d: 0, s: slot(9) }, { d: 0, s: slot(9, 30) }), mon);
  assert.deepEqual(startsInRange(short, 120, TZ), []);
});

test("候補の生成: 複数日は各日の同じ時間帯、逆方向でも同じ結果", () => {
  const fwd = rectToRange(normalizeRect({ d: 0, s: slot(10) }, { d: 2, s: slot(11, 30) }), mon);
  const rev = rectToRange(normalizeRect({ d: 2, s: slot(11, 30) }, { d: 0, s: slot(10) }), mon);
  assert.deepEqual(startsInRange(fwd, 60, TZ), startsInRange(rev, 60, TZ));
  assert.deepEqual(iso(startsInRange(fwd, 60, TZ)), [
    "2026-12-14T01:00:00.000Z",
    "2026-12-14T02:00:00.000Z",
    "2026-12-15T01:00:00.000Z",
    "2026-12-15T02:00:00.000Z",
    "2026-12-16T01:00:00.000Z",
    "2026-12-16T02:00:00.000Z",
  ]);
  // 月末をまたぐ
  const r = rectToRange(normalizeRect({ d: 0, s: slot(9) }, { d: 1, s: slot(9, 30) }), { y: 2026, m: 12, d: 31 });
  assert.deepEqual(iso(startsInRange(r, 60, TZ)), ["2026-12-31T00:00:00.000Z", "2027-01-01T00:00:00.000Z"]);
});

test("範囲との重なり: 範囲の外の時間帯・日付は含まない", () => {
  const r = rectToRange(normalizeRect({ d: 1, s: slot(10) }, { d: 2, s: slot(10, 30) }), mon); // 火・水の 10:00〜11:00
  const w = rangeWindows(r, TZ);
  const t = (s: string) => new Date(s).getTime();
  assert.equal(intersectsRange(t("2026-12-15T01:00:00Z"), t("2026-12-15T02:00:00Z"), w), true);
  assert.equal(intersectsRange(t("2026-12-16T00:30:00Z"), t("2026-12-16T01:30:00Z"), w), true); // 9:30〜10:30 は一部重なる
  assert.equal(intersectsRange(t("2026-12-15T02:00:00Z"), t("2026-12-15T03:00:00Z"), w), false); // 11:00 開始は範囲外
  assert.equal(intersectsRange(t("2026-12-14T01:00:00Z"), t("2026-12-14T02:00:00Z"), w), false); // 月曜は範囲外
  assert.equal(intersectsRange(t("2026-12-17T01:00:00Z"), t("2026-12-17T02:00:00Z"), w), false);
});

test("一括追加: 同一の候補は重複させず、重なり・過去・1年先・件数の上限を守る", () => {
  const H = 3600_000;
  const now = Date.UTC(2026, 11, 14, 0, 30);
  const base = Date.UTC(2026, 11, 14, 0);
  const gen = [0, 1, 2, 3].map((i) => base + i * H); // 9:00〜12:00 開始
  const opts = { now, maxFutureMs: 365 * 24 * H, maxSlots: 100 };
  // 9:00 は過去、10:00 は既存と同一、11:30 開始の既存は 11:00・12:00 と重なる
  const p = planAdd([base + H, base + 2.5 * H], gen, H, opts);
  assert.deepEqual(p.add, []);
  assert.deepEqual({ past: p.past, overlap: p.overlap }, { past: 1, overlap: 2 });
  const q = planAdd([base + H], gen, H, opts);
  assert.deepEqual(iso(q.add), iso([base + 2 * H, base + 3 * H]));
  // 件数の上限
  const r = planAdd([], gen, H, { ...opts, now: base, maxSlots: 2 });
  assert.equal(r.add.length, 2);
  assert.equal(r.limit, 2);
  // 1年より先
  const f = planAdd([], gen, H, { ...opts, now: base, maxFutureMs: 2 * H });
  assert.equal(f.add.length, 3);
  assert.equal(f.future, 1);
  // 同じ開始時刻が重複して渡されても1件
  assert.equal(planAdd([], [base, base], H, { ...opts, now: base }).add.length, 1);
});

test("ヒートマップ: 共通の尺度で0〜4、0人は0", () => {
  assert.equal(heatLevel(0, 5), 0);
  assert.equal(heatLevel(1, 5), 1);
  assert.equal(heatLevel(2, 5), 2);
  assert.equal(heatLevel(3, 5), 3);
  assert.equal(heatLevel(4, 5), 4);
  assert.equal(heatLevel(5, 5), 4);
  assert.equal(heatLevel(1, 1), 4);
  assert.equal(heatLevel(1, 0), 0);
  assert.equal(heatLevel(3, 10) < heatLevel(6, 10), true);
});

test("0分は各30分枠の開始に置き、範囲の左端だけを含む", () => {
  const range = { fromDay: mon, toDay: mon, fromMin: 0, toMin: 60 };
  const windows = rangeWindows(range, TZ);
  const [[start, end]] = windows;
  assert.deepEqual(startsInRange(range, 0, TZ), [start, start + 30 * 60000]);
  assert.ok(intersectsRange(start, start, windows));
  assert.ok(!intersectsRange(end, end, windows));
});

// カレンダーの範囲選択（ドラッグ）とヒートマップの計算。画面に依存しない純粋な関数のみ
import { addDays, civilKey, overlaps, zonedToUtc, type CivilDate } from "./time.ts";

export const STEP_MIN = 30; // カレンダーの時刻刻み（分）

// ドラッグの始点・終点の枠（列番号・枠番号）から、向きによらない矩形を作る
export type CellPos = { d: number; s: number };
export type CellRect = { d0: number; d1: number; s0: number; s1: number };
export function normalizeRect(a: CellPos, b: CellPos): CellRect {
  return { d0: Math.min(a.d, b.d), d1: Math.max(a.d, b.d), s0: Math.min(a.s, b.s), s1: Math.max(a.s, b.s) };
}

// 日付の範囲と、各日に共通の時間帯（0:00 からの分。終了は含まない）
export type DayRange = { fromDay: CivilDate; toDay: CivilDate; fromMin: number; toMin: number };
export function rectToRange(rect: CellRect, firstDay: CivilDate): DayRange {
  return {
    fromDay: addDays(firstDay, rect.d0),
    toDay: addDays(firstDay, rect.d1),
    fromMin: rect.s0 * STEP_MIN,
    toMin: (rect.s1 + 1) * STEP_MIN,
  };
}

function rangeDays(r: DayRange): CivilDate[] {
  const out: CivilDate[] = [];
  for (let d = r.fromDay; civilKey(d) <= civilKey(r.toDay); d = addDays(d, 1)) out.push(d);
  return out;
}

const at = (day: CivilDate, min: number, tz: string) => zonedToUtc(day, Math.floor(min / 60), min % 60, tz).getTime();

// 各日の時間帯をUTCの区間にしたもの
export function rangeWindows(r: DayRange, tz: string): [number, number][] {
  return rangeDays(r).map((d) => [at(d, r.fromMin, tz), at(d, r.toMin, tz)]);
}

// 範囲の開始時刻から所要時間ごとに隙間なく並べた開始時刻。所要時間に満たない末尾は切り捨てる
export function startsInRange(r: DayRange, durationMin: number, tz: string): number[] {
  // 点の予定はカレンダーの各枠の開始時刻に置く。
  const step = durationMin === 0 ? STEP_MIN : durationMin;
  const out: number[] = [];
  for (const d of rangeDays(r)) {
    for (let m = r.fromMin; m + step <= r.toMin; m += step) out.push(at(d, m, tz));
  }
  return out;
}

export function allDayStartsInRange(r: DayRange, tz: string): number[] {
  return rangeDays(r).map((d) => at(d, 0, tz));
}

// 範囲と重なる区間（候補）かどうか
export function intersectsRange(start: number, end: number, windows: [number, number][]): boolean {
  return windows.some(([s, e]) => overlaps(start, end, s, e));
}

// 一括追加の計画。既存の候補と同一・重なる枠、過去、上限より先、件数の上限を超える分は追加しない
export type AddPlan = { add: number[]; overlap: number; past: number; future: number; limit: number };
export function planAdd(
  existing: number[],
  generated: number[],
  durationMs: number,
  opts: { now: number; maxFutureMs: number; maxSlots: number },
): AddPlan {
  const plan: AddPlan = { add: [], overlap: 0, past: 0, future: 0, limit: 0 };
  const taken = [...existing];
  for (const t of [...new Set(generated)].sort((a, b) => a - b)) {
    if (t < opts.now) plan.past++;
    else if (t > opts.now + opts.maxFutureMs) plan.future++;
    else if (taken.includes(t)) continue; // 完全に同一の候補は数えずに飛ばす
    else if (taken.some((s) => t < s + durationMs && t + durationMs > s)) plan.overlap++;
    else if (taken.length >= opts.maxSlots) plan.limit++;
    else {
      plan.add.push(t);
      taken.push(t);
    }
  }
  return plan;
}

// 参加人数の濃淡（0〜4）。全候補で共通の尺度（回答者数）に対する割合で決め、0人は0
export function heatLevel(count: number, scale: number): number {
  if (count <= 0 || scale <= 0) return 0;
  return Math.min(4, Math.ceil((count / scale) * 4));
}

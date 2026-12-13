// カレンダーの期間移動の計算（画面に依存しない）
import { addDays, weekdayOf, type CivilDate } from "./time.ts";

// 月曜始まりの週の初日
export function startOfWeek(c: CivilDate): CivilDate {
  return addDays(c, -((weekdayOf(c) + 6) % 7));
}

// 日付選択の月間表示: その月の1日を含む週の月曜から6週（42日）
export function monthGrid(y: number, m: number): CivilDate[] {
  const first = startOfWeek({ y, m, d: 1 });
  return Array.from({ length: 42 }, (_, i) => addDays(first, i));
}

// n か月後（負なら前）の年月。12月の翌月は翌年1月、1月の前月は前年12月
export function shiftMonth(y: number, m: number, n: number): { y: number; m: number } {
  const i = y * 12 + (m - 1) + n;
  return { y: Math.floor(i / 12), m: (((i % 12) + 12) % 12) + 1 };
}

// 表示の先頭にできる列番号。列0は月曜で、広い画面（7日表示）は週の先頭、狭い画面は1日単位
export function alignIndex(idx: number, daysPerStep: number): number {
  return Math.floor(Math.max(0, idx) / daysPerStep) * daysPerStep;
}

// 日付選択の後のクリックを、カレンダーの候補の操作として扱うか
// - 日付選択を開いている間のクリックは扱わない（外側を押して閉じる操作・背後の枠への誤操作）
// - 日付を押した操作に続く連続クリック（ダブルクリック・ダブルタップの2回目以降。detail >= 2）は、閉じた日付選択の背後の枠に当たるため扱わない
// - 連続クリックが途切れたら（detail が 1 または 0）以降は通常どおり扱う
export type PickGuard = { pickerOpen: boolean; afterPick: boolean };
export function guardCalendarClick(g: PickGuard, detail: number): { block: boolean; afterPick: boolean } {
  if (g.pickerOpen) return { block: true, afterPick: g.afterPick };
  if (g.afterPick && detail >= 2) return { block: true, afterPick: true };
  return { block: false, afterPick: false };
}

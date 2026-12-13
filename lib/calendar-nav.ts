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

// 表示の先頭にできる列番号。列0は月曜で、広い画面（7日表示）は週の先頭、狭い画面は1日単位
export function alignIndex(idx: number, daysPerStep: number): number {
  return Math.floor(Math.max(0, idx) / daysPerStep) * daysPerStep;
}

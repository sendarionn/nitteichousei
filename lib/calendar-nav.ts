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

// 左右は日付、上下は表示中の日付にある候補の時刻を示す。
// 座標は時刻列・日付見出しを除いたカレンダー本体のCSSピクセル。
type Bounds = { left: number; right: number; top: number; bottom: number };
export type Direction = "left" | "right" | "up" | "down";

export function offscreenCandidates<T extends Bounds>(items: T[], view: Bounds) {
  const groups = new Map<Direction, { count: number; target: T; distance: number }>();
  for (const item of items) {
    // 日幅の端数による1px未満の重なりは表示外とする。
    const dx = Math.max(view.left - item.right, item.left - view.right);
    const dy = Math.max(view.top - item.bottom, item.top - view.bottom);
    let direction: Direction;
    if (dx > -1) direction = item.left < view.left ? "left" : "right";
    else if (dy > -1) direction = item.top < view.top ? "up" : "down";
    else continue;
    const distance = Math.hypot(Math.max(0, dx), Math.max(0, dy));
    const group = groups.get(direction);
    if (!group) groups.set(direction, { count: 1, target: item, distance });
    else {
      group.count++;
      if (distance < group.distance) {
        group.target = item;
        group.distance = distance;
      }
    }
  }
  return groups;
}

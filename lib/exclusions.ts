import holiday from "@holiday-jp/holiday_jp";
import { civilKey, civilOf, weekdayOf, type CivilDate } from "./time.ts";

export const filters = ["平日", "土日", "祝日"] as const;
export type Filter = typeof filters[number];

export function excluded(day: CivilDate, active: Filter[]) {
  if (!active.length) return false;
  const weekday = weekdayOf(day);
  const weekend = weekday === 0 || weekday === 6;
  const national = holiday.isHoliday(civilKey(day));
  return (active.includes("祝日") && national) ||
    (weekend ? active.includes("土日") : !national && active.includes("平日"));
}

// 候補は終日または最大8時間。終了時刻ちょうどは含めない。
export function hitsExcluded(start: number, end: number, tz: string, active: Filter[]) {
  if (!active.length) return false;
  return excluded(civilOf(new Date(start), tz), active) ||
    (end > start && excluded(civilOf(new Date(end - 1), tz), active));
}

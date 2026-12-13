import { MAX_BUSY_RANGE_MS as MAX } from "../lib/validate.ts";
import { overlaps } from "../lib/time.ts";
import type { Slot } from "@/lib/types.ts";

// 候補日時全体をカバーする取得期間（FreeBusyの上限に合わせて切り詰める）
export function candidateRange(slots: Slot[]): { min: Date; max: Date } | null {
  if (slots.length === 0) return null;
  const min = Math.min(...slots.map((s) => new Date(s.start).getTime()));
  // FreeBusyの取得上限は排他的。最後の点も取得対象に含める。
  const max = Math.max(...slots.map((s) => new Date(s.end).getTime() + (s.start === s.end ? 60000 : 0)));
  return { min: new Date(min), max: new Date(Math.min(max, min + MAX)) };
}

export function isBusy(slot: Slot, busy: { start: string; end: string }[]): boolean {
  const s = new Date(slot.start).getTime();
  const e = new Date(slot.end).getTime();
  return busy.some((b) => overlaps(s, e, new Date(b.start).getTime(), new Date(b.end).getTime()));
}

// 候補の間が大きく空いていても全候補を上限内のリクエストで確認する。
export function busyCheckRanges(starts: number[], endOf: (start: number) => number) {
  const ranges: { from: number; to: number }[] = [];
  for (const start of [...starts].sort((a, b) => a - b)) {
    const end = Math.max(start + 60000, endOf(start));
    const last = ranges.at(-1);
    if (last && end - last.from <= MAX) last.to = Math.max(last.to, end);
    else ranges.push({ from: start, to: end });
  }
  return ranges;
}

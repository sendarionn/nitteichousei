import { overlaps } from "../lib/time.ts";
import type { Slot } from "@/lib/types.ts";

const MAX = 62 * 24 * 3600_000;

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

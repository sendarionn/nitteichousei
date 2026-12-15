// タイムゾーン付き日時の計算と表示。外部ライブラリを使わず Intl のみで実装する

export type CivilDate = { y: number; m: number; d: number };

const WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

const dtfCache = new Map<string, Intl.DateTimeFormat>();
function partsFormatter(tz: string): Intl.DateTimeFormat {
  let f = dtfCache.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
    dtfCache.set(tz, f);
  }
  return f;
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length === 0 || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function zonedParts(date: Date, tz: string) {
  const p: Record<string, string> = {};
  for (const x of partsFormatter(tz).formatToParts(date)) p[x.type] = x.value;
  const y = Number(p.year);
  const m = Number(p.month);
  const d = Number(p.day);
  return {
    y,
    m,
    d,
    h: Number(p.hour),
    mi: Number(p.minute),
    s: Number(p.second),
    weekday: new Date(Date.UTC(y, m - 1, d)).getUTCDay(),
  };
}

// date 時点の tz のUTCオフセット（分）
export function tzOffsetMinutes(date: Date, tz: string): number {
  const p = zonedParts(date, tz);
  const asUtc = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi, p.s);
  const t = Math.floor(date.getTime() / 1000) * 1000;
  return (asUtc - t) / 60000;
}

// tz における壁時計の日時をUTCの Date に変換する
export function zonedToUtc(c: CivilDate, h: number, mi: number, tz: string): Date {
  const guess = Date.UTC(c.y, c.m - 1, c.d, h, mi);
  const off1 = tzOffsetMinutes(new Date(guess), tz);
  let t = guess - off1 * 60000;
  const off2 = tzOffsetMinutes(new Date(t), tz);
  if (off2 !== off1) t = guess - off2 * 60000;
  return new Date(t);
}

export function civilOf(date: Date, tz: string): CivilDate {
  const p = zonedParts(date, tz);
  return { y: p.y, m: p.m, d: p.d };
}

export function addDays(c: CivilDate, n: number): CivilDate {
  const t = new Date(Date.UTC(c.y, c.m - 1, c.d + n));
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate() };
}

export function weekdayOf(c: CivilDate): number {
  return new Date(Date.UTC(c.y, c.m - 1, c.d)).getUTCDay();
}

export function civilKey(c: CivilDate): string {
  return `${c.y}-${String(c.m).padStart(2, "0")}-${String(c.d).padStart(2, "0")}`;
}

const pad = (n: number) => String(n).padStart(2, "0");

export function formatDay(c: CivilDate): string {
  return `${c.m}/${c.d}(${WEEKDAYS[weekdayOf(c)]})`;
}

// 開始日時順の候補から、イベント現地の日付を重複なくプレビューに載せる。
export function formatPreviewDays(slots: readonly { start: string }[], tz: string): string {
  const days = new Map<string, string>();
  for (const slot of slots) {
    const day = civilOf(new Date(slot.start), tz);
    days.set(civilKey(day), formatDay(day));
    if (days.size > 5) break;
  }
  return [...days.values()].slice(0, 5).join("、") + (days.size > 5 ? "…" : "");
}

export function formatTime(date: Date, tz: string): string {
  const p = zonedParts(date, tz);
  return `${pad(p.h)}:${pad(p.mi)}`;
}

// 例: 12/15(火) 10:00–11:00
export function formatRange(start: Date, end: Date, tz: string): string {
  const s = zonedParts(start, tz);
  const e = zonedParts(end, tz);
  const sameDay = s.y === e.y && s.m === e.m && s.d === e.d;
  const head = `${s.m}/${s.d}(${WEEKDAYS[s.weekday]}) ${pad(s.h)}:${pad(s.mi)}`;
  if (start.getTime() === end.getTime()) return head;
  const tail = sameDay
    ? `${pad(e.h)}:${pad(e.mi)}`
    : `${e.m}/${e.d}(${WEEKDAYS[e.weekday]}) ${pad(e.h)}:${pad(e.mi)}`;
  return `${head}–${tail}`;
}

// 例: 2026年12月15日(火) 10:00–11:00
export function formatRangeLong(start: Date, end: Date, tz: string): string {
  const s = zonedParts(start, tz);
  return `${s.y}年${formatRange(start, end, tz).replace("/", "月").replace("(", "日(")}`;
}

export function formatEventRange(start: Date, end: Date, tz: string, allDay = false): string {
  return allDay ? `${formatDay(civilOf(start, tz))} 終日` : formatRange(start, end, tz);
}

export function formatEventRangeLong(start: Date, end: Date, tz: string, allDay = false): string {
  if (!allDay) return formatRangeLong(start, end, tz);
  const c = civilOf(start, tz);
  return `${c.y}年${c.m}月${c.d}日(${WEEKDAYS[weekdayOf(c)]}) 終日`;
}

export function formatDuration(min: number): string {
  if (min < 60) return `${min}分`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h}時間${m}分` : `${h}時間`;
}

export function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  // 0分の候補は点として扱い、区間の開始を含み終了を含まない。
  return aStart === bStart || (aStart < bEnd && bStart < aEnd);
}

import { buildIcs, googleCalendarUrl, microsoft365Url, outlookComUrl, type CalendarEvent } from "./calendar-links.ts";
import type { PublicEvent } from "./types.ts";

export function confirmedSlot(ev: PublicEvent) {
  return ev.slots.find((s) => s.id === ev.confirmedSlotId) ?? null;
}

export function calendarEventOf(ev: PublicEvent, origin: string): CalendarEvent | null {
  const slot = confirmedSlot(ev);
  if (!slot) return null;
  return {
    uid: `${ev.id}@nitteichousei`,
    title: ev.title,
    description: ev.description,
    url: `${origin}/e/${ev.id}`,
    start: new Date(slot.start),
    end: new Date(slot.end),
    allDay: ev.allDay,
    timezone: ev.timezone,
  };
}

// primary: 確定後の画面で主要ボタンとして先頭に表示する
export type CalendarLinks = { label: string; href: string; download?: boolean; primary?: boolean }[];

// いずれも予定作成画面へのURLかICSファイルで、カレンダーへの書き込み権限や事前の連携は不要

export function calendarLinks(ev: PublicEvent, origin: string): CalendarLinks {
  const c = calendarEventOf(ev, origin);
  if (!c) return [];
  const ics = `${origin}/api/events/${ev.id}/ics`;
  return [
    { label: "Googleカレンダーに追加", href: googleCalendarUrl(c), primary: true },
    { label: "Appleカレンダー", href: ics, download: true },
    { label: "Outlook.com", href: outlookComUrl(c) },
    { label: "Microsoft 365", href: microsoft365Url(c) },
    { label: "その他（ICSファイル）", href: ics, download: true },
  ];
}

export function icsOf(ev: PublicEvent, origin: string): string | null {
  const c = calendarEventOf(ev, origin);
  return c ? buildIcs(c) : null;
}

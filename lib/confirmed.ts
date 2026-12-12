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
  };
}

export type CalendarLinks = { label: string; href: string; download?: boolean }[];

export function calendarLinks(ev: PublicEvent, origin: string): CalendarLinks {
  const c = calendarEventOf(ev, origin);
  if (!c) return [];
  const ics = `${origin}/api/events/${ev.id}/ics`;
  return [
    { label: "Googleカレンダー", href: googleCalendarUrl(c) },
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

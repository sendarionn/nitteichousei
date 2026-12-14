// 候補をGoogleカレンダーへ登録するためのURLを生成する

import { civilKey, civilOf } from "./time.ts";

export type CalendarEvent = {
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
  allDay?: boolean;
  timezone?: string;
};

function utcBasic(d: Date): string {
  return d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
}

function details(ev: CalendarEvent): string {
  return ev.description ? `${ev.description}\n\n${ev.url}` : ev.url;
}

export function googleCalendarUrl(ev: CalendarEvent): string {
  const dates = ev.allDay && ev.timezone
    ? `${civilKey(civilOf(ev.start, ev.timezone)).replaceAll("-", "")}/${civilKey(civilOf(ev.end, ev.timezone)).replaceAll("-", "")}`
    : `${utcBasic(ev.start)}/${utcBasic(ev.end)}`;
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates,
    details: details(ev),
  });
  return `https://calendar.google.com/calendar/render?${q}`;
}

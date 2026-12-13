// 確定した予定をカレンダーへ登録するためのURLとICSを生成する

import { civilKey, civilOf, type CivilDate } from "./time.ts";

export type CalendarEvent = {
  uid: string;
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

function utcIso(d: Date): string {
  return d.toISOString().replace(/\.\d{3}/, "");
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

// 指定日の日表示を開くURL。日付はカレンダー列の日付（イベントのタイムゾーン）を渡す
// 認証情報や参照元を含めない固定形式のURLとする
export function googleCalendarDayUrl(c: CivilDate): string {
  return `https://calendar.google.com/calendar/u/0/r/day/${c.y}/${c.m}/${c.d}`;
}

function outlookUrl(host: string, ev: CalendarEvent): string {
  const start = ev.allDay && ev.timezone ? civilKey(civilOf(ev.start, ev.timezone)) : utcIso(ev.start);
  const end = ev.allDay && ev.timezone ? civilKey(civilOf(ev.end, ev.timezone)) : utcIso(ev.end);
  const q = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: ev.title,
    startdt: start,
    enddt: end,
    body: details(ev),
  });
  if (ev.allDay) q.set("allday", "true");
  return `https://${host}/calendar/0/action/compose?${q}`;
}

export function outlookComUrl(ev: CalendarEvent): string {
  return outlookUrl("outlook.live.com", ev);
}

export function microsoft365Url(ev: CalendarEvent): string {
  return outlookUrl("outlook.office.com", ev);
}

function escapeText(s: string): string {
  return s
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

// RFC 5545: 1行75オクテットで折り返す（UTF-8の文字境界を壊さない）
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let cur = "";
  let bytes = 0;
  for (const ch of line) {
    const b = enc.encode(ch).length;
    const limit = out.length === 0 ? 75 : 74;
    if (bytes + b > limit) {
      out.push(cur);
      cur = "";
      bytes = 0;
    }
    cur += ch;
    bytes += b;
  }
  out.push(cur);
  return out.join("\r\n ");
}

export function buildIcs(ev: CalendarEvent, now = new Date()): string {
  const start = ev.allDay && ev.timezone
    ? `DTSTART;VALUE=DATE:${civilKey(civilOf(ev.start, ev.timezone)).replaceAll("-", "")}`
    : `DTSTART:${utcBasic(ev.start)}`;
  const end = ev.allDay && ev.timezone
    ? `DTEND;VALUE=DATE:${civilKey(civilOf(ev.end, ev.timezone)).replaceAll("-", "")}`
    : `DTEND:${utcBasic(ev.end)}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//nitteichousei//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `DTSTAMP:${utcBasic(now)}`,
    start,
    // DATE-TIME の DTEND 省略は開始と同時に終了する予定（RFC 5545）。
    ...(ev.start.getTime() === ev.end.getTime() ? [] : [end]),
    `SUMMARY:${escapeText(ev.title)}`,
    `DESCRIPTION:${escapeText(details(ev))}`,
    `URL:${ev.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

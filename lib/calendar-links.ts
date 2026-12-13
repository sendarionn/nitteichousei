// 確定した予定をカレンダーへ登録するためのURLとICSを生成する

import type { CivilDate } from "./time.ts";

export type CalendarEvent = {
  uid: string;
  title: string;
  description: string;
  url: string;
  start: Date;
  end: Date;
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
  const q = new URLSearchParams({
    action: "TEMPLATE",
    text: ev.title,
    dates: `${utcBasic(ev.start)}/${utcBasic(ev.end)}`,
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
  const q = new URLSearchParams({
    path: "/calendar/action/compose",
    rru: "addevent",
    subject: ev.title,
    startdt: utcIso(ev.start),
    enddt: utcIso(ev.end),
    body: details(ev),
  });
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
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//nitteichousei//JA",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${ev.uid}`,
    `DTSTAMP:${utcBasic(now)}`,
    `DTSTART:${utcBasic(ev.start)}`,
    `DTEND:${utcBasic(ev.end)}`,
    `SUMMARY:${escapeText(ev.title)}`,
    `DESCRIPTION:${escapeText(details(ev))}`,
    `URL:${ev.url}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.map(fold).join("\r\n") + "\r\n";
}

import assert from "node:assert/strict";
import { test } from "node:test";
import { civilOf } from "../lib/time.ts";
import { buildIcs, googleCalendarDayUrl, googleCalendarUrl, microsoft365Url, outlookComUrl } from "../lib/calendar-links.ts";

const ev = {
  uid: "abc@nitteichousei",
  title: "定例会議, 第1回; 確認",
  description: "議題:\n- 予算",
  url: "https://example.com/e/abc",
  start: new Date("2026-12-15T01:00:00Z"),
  end: new Date("2026-12-15T02:00:00Z"),
};

test("Googleカレンダー登録URL", () => {
  const u = new URL(googleCalendarUrl(ev));
  assert.equal(u.hostname, "calendar.google.com");
  assert.equal(u.searchParams.get("action"), "TEMPLATE");
  assert.equal(u.searchParams.get("dates"), "20261215T010000Z/20261215T020000Z");
  assert.equal(u.searchParams.get("text"), ev.title);
});

test("Outlook.com / Microsoft 365 登録URL", () => {
  const a = new URL(outlookComUrl(ev));
  const b = new URL(microsoft365Url(ev));
  assert.equal(a.hostname, "outlook.live.com");
  assert.equal(b.hostname, "outlook.office.com");
  assert.equal(a.searchParams.get("startdt"), "2026-12-15T01:00:00Z");
  assert.equal(b.searchParams.get("enddt"), "2026-12-15T02:00:00Z");
});

test("ICS: エスケープ・CRLF・折り返し", () => {
  const ics = buildIcs({ ...ev, description: "あ".repeat(60) }, new Date("2026-12-01T00:00:00Z"));
  assert.ok(ics.includes("DTSTART:20261215T010000Z\r\n"));
  assert.ok(ics.includes("SUMMARY:定例会議\\, 第1回\; 確認\r\n"));
  assert.ok(ics.endsWith("END:VCALENDAR\r\n"));
  for (const line of ics.split("\r\n")) assert.ok(new TextEncoder().encode(line).length <= 75, line);
  const unfolded = ics.replace(/\r\n /g, "");
  assert.ok(unfolded.includes(`DESCRIPTION:${"あ".repeat(60)}\\n\\nhttps://example.com/e/abc`));
});

test("Googleカレンダー日表示URLは列の日付を使う", () => {
  assert.equal(googleCalendarDayUrl({ y: 2026, m: 12, d: 15 }), "https://calendar.google.com/calendar/u/0/r/day/2026/12/15");
  // UTCでは12/14だが、Asia/Tokyoの列では12/15
  const t = new Date("2026-12-14T16:30:00Z");
  assert.equal(googleCalendarDayUrl(civilOf(t, "Asia/Tokyo")), "https://calendar.google.com/calendar/u/0/r/day/2026/12/15");
  assert.equal(googleCalendarDayUrl(civilOf(t, "America/Los_Angeles")), "https://calendar.google.com/calendar/u/0/r/day/2026/12/14");
  // 年末の日付境界
  assert.equal(googleCalendarDayUrl(civilOf(new Date("2026-12-31T15:00:00Z"), "Asia/Tokyo")), "https://calendar.google.com/calendar/u/0/r/day/2027/1/1");
});

test("終日はGoogleとICSへ日付として渡す", () => {
  const allDay = {
    ...ev,
    start: new Date("2026-03-08T05:00:00Z"),
    end: new Date("2026-03-09T04:00:00Z"),
    allDay: true,
    timezone: "America/New_York",
  };
  const google = new URL(googleCalendarUrl(allDay));
  assert.equal(google.searchParams.get("dates"), "20260308/20260309");
  const outlook = new URL(outlookComUrl(allDay));
  assert.equal(outlook.searchParams.get("allday"), "true");
  assert.equal(outlook.searchParams.get("startdt"), "2026-03-08");
  const ics = buildIcs(allDay);
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20260308\r\n"));
  assert.ok(ics.includes("DTEND;VALUE=DATE:20260309\r\n"));
});

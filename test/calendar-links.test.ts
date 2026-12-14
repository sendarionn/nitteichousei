import assert from "node:assert/strict";
import { test } from "node:test";
import { googleCalendarUrl } from "../lib/calendar-links.ts";

const ev = {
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

test("終日はGoogleへ日付として渡す", () => {
  const allDay = {
    ...ev,
    start: new Date("2026-03-08T05:00:00Z"),
    end: new Date("2026-03-09T04:00:00Z"),
    allDay: true,
    timezone: "America/New_York",
  };
  const google = new URL(googleCalendarUrl(allDay));
  assert.equal(google.searchParams.get("dates"), "20260308/20260309");
});

test("0分の候補は同じ開始・終了時刻を渡す", () => {
  const url = new URL(googleCalendarUrl({ ...ev, end: ev.start }));
  assert.equal(url.searchParams.get("dates"), "20261215T010000Z/20261215T010000Z");
  assert.equal(url.searchParams.get("details"), ev.description + "\n\n" + ev.url);
});

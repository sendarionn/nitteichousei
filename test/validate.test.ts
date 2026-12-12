import assert from "node:assert/strict";
import { test } from "node:test";
import { bestSlotIds, tally } from "../lib/types.ts";
import { InputError, parseNewEvent, parseResponse } from "../lib/validate.ts";

const now = new Date("2026-12-13T00:00:00Z");

test("イベント作成の入力検証", () => {
  const r = parseNewEvent(
    {
      title: " 会議 ",
      durationMinutes: 60,
      timezone: "Asia/Tokyo",
      starts: ["2026-12-16T01:00:00Z", "2026-12-15T01:00:00Z", "2026-12-15T01:00:00Z"],
    },
    now,
  );
  assert.equal(r.title, "会議");
  assert.deepEqual(r.starts.map((d) => d.toISOString()), ["2026-12-15T01:00:00.000Z", "2026-12-16T01:00:00.000Z"]);
  assert.throws(() => parseNewEvent({ title: "", durationMinutes: 60, timezone: "Asia/Tokyo", starts: [] }, now), InputError);
  assert.throws(() => parseNewEvent({ title: "a", durationMinutes: 7, timezone: "Asia/Tokyo", starts: ["2026-12-15T01:00:00Z"] }, now), InputError);
  assert.throws(() => parseNewEvent({ title: "a", durationMinutes: 60, timezone: "Mars/Base", starts: ["2026-12-15T01:00:00Z"] }, now), InputError);
  assert.throws(() => parseNewEvent({ title: "a", durationMinutes: 60, timezone: "Asia/Tokyo", starts: ["2026-01-01T00:00:00Z"] }, now), InputError);
});

test("回答の入力検証: 全候補への回答が必要、余分なキーは無視", () => {
  const r = parseResponse({ name: "A", email: "", answers: { s1: "yes", s2: "no", x: "yes" } }, ["s1", "s2"]);
  assert.deepEqual(r, { name: "A", email: null, answers: { s1: "yes", s2: "no" } });
  assert.throws(() => parseResponse({ name: "A", answers: { s1: "yes" } }, ["s1", "s2"]), InputError);
  assert.throws(() => parseResponse({ name: "A", email: "bad", answers: { s1: "yes" } }, ["s1"]), InputError);
});

test("集計と最多候補", () => {
  const ev = {
    slots: [
      { id: "a", start: "", end: "" },
      { id: "b", start: "", end: "" },
      { id: "c", start: "", end: "" },
    ],
    participants: [
      { id: "1", name: "x", answers: { a: "yes", b: "yes", c: "no" } as const },
      { id: "2", name: "y", answers: { a: "yes", b: "maybe", c: "no" } as const },
      { id: "3", name: "z", answers: { a: "no", b: "yes", c: "maybe" } as const },
    ],
  };
  const t = tally(ev);
  assert.deepEqual(t.b, { yes: 2, maybe: 1, no: 0 });
  assert.deepEqual([...bestSlotIds(t)], ["b"]);
  assert.equal(bestSlotIds(tally({ slots: ev.slots, participants: [] })).size, 0);
});

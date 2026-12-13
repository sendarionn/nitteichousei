import assert from "node:assert/strict";
import { test } from "node:test";
import { bestSlotIds, tally, tallyWithOwn, toParticipant } from "../lib/types.ts";
import { InputError, parseNewEvent, parseParticipant } from "../lib/validate.ts";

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

test("終日イベントはタイムゾーンの日付境界へ正規化する", () => {
  const r = parseNewEvent({
    title: "終日",
    durationMinutes: 60,
    allDay: true,
    timezone: "America/New_York",
    starts: ["2026-03-08T16:00:00Z", "2026-03-08T20:00:00Z"],
  }, new Date("2026-03-01T00:00:00Z"));
  assert.equal(r.allDay, true);
  assert.deepEqual(r.starts.map((d) => d.toISOString()), ["2026-03-08T05:00:00.000Z"]);
});

test("所要時間は0分から8時間まで30分刻み", () => {
  const base = { title: "通常", timezone: "Asia/Tokyo", starts: ["2026-12-15T01:00:00Z"] };
  for (let durationMinutes = 0; durationMinutes <= 480; durationMinutes += 30) {
    assert.equal(parseNewEvent({ ...base, durationMinutes }, now).durationMinutes, durationMinutes);
  }
  for (const durationMinutes of [-30, 15, 45, 75, 465, 495, 510]) {
    assert.throws(() => parseNewEvent({ ...base, durationMinutes }, now), InputError);
  }
});

test("イベント名は必須。未指定・空欄・空白のみ・101文字以上はエラー", () => {
  const base = { durationMinutes: 60, timezone: "Asia/Tokyo", starts: ["2026-12-15T01:00:00Z"] };
  for (const title of [undefined, null, "", " ", " 　\t"]) {
    assert.throws(() => parseNewEvent({ ...base, title }, now), (e: unknown) => e instanceof InputError && e.message === "イベント名を入力してください");
  }
  assert.equal(parseNewEvent({ ...base, title: "定例" }, now).title, "定例");
  assert.equal(parseNewEvent({ ...base, title: "a".repeat(100) }, now).title.length, 100);
  assert.throws(() => parseNewEvent({ ...base, title: "a".repeat(101) }, now), InputError);
  // 説明は旧APIとの互換のため受け付ける
  assert.equal(parseNewEvent({ ...base, title: "定例", description: "議題" }, now).description, "議題");
  assert.equal(parseNewEvent({ ...base, title: "定例" }, now).description, "");
});

test("参加者の登録: 名前必須、available 省略は未回答", () => {
  assert.deepEqual(parseParticipant({ name: "A" }, ["s1"], true), { name: "A" });
  assert.throws(() => parseParticipant({ name: " " }, ["s1"], true), InputError);
});

test("メールアドレスは受け付けず、旧クライアントが送っても結果に含めない", () => {
  assert.deepEqual(parseParticipant({ name: "A", email: "a@example.com" }, ["s1"], true), { name: "A" });
  assert.deepEqual(parseParticipant({ name: "A", email: "bad" }, ["s1"], true), { name: "A" });
  assert.deepEqual(parseParticipant({ email: "a@example.com", available: ["s1"] }, ["s1"], false), { available: ["s1"] });
});

test("参加者の更新: 指定した項目のみ、[] は全候補不参加、不明な候補は拒否", () => {
  assert.deepEqual(parseParticipant({ available: ["s2", "s1", "s2"] }, ["s1", "s2"], false), { available: ["s2", "s1"] });
  assert.deepEqual(parseParticipant({ available: [] }, ["s1"], false), { available: [] });
  assert.deepEqual(parseParticipant({ name: "B" }, ["s1"], false), { name: "B" });
  assert.throws(() => parseParticipant({ available: ["x"] }, ["s1"], false), InputError);
  assert.throws(() => parseParticipant({ available: "s1" }, ["s1"], false), InputError);
});

test("旧データとの互換: △(maybe) は不参加、回答行なしは未回答", () => {
  const legacy = toParticipant({ id: "1", name: "x" }, [
    { slot_id: "a", value: "yes" },
    { slot_id: "b", value: "maybe" },
    { slot_id: "c", value: "no" },
  ]);
  assert.deepEqual(legacy, { id: "1", name: "x", answered: true, available: ["a"] });
  assert.deepEqual(toParticipant({ id: "2", name: "y" }, []), { id: "2", name: "y", answered: false, available: [] });
  const allNo = toParticipant({ id: "3", name: "z" }, [{ slot_id: "a", value: "no" }]);
  assert.equal(allNo.answered, true);
  assert.deepEqual(allNo.available, []);
});

test("集計と最多候補", () => {
  const slots = ["a", "b", "c"].map((id) => ({ id, start: "", end: "" }));
  const participants = [
    { id: "1", name: "x", answered: true, available: ["a", "b"] },
    { id: "2", name: "y", answered: true, available: ["b"] },
    { id: "3", name: "z", answered: false, available: [] },
  ];
  const t = tally({ slots, participants });
  assert.deepEqual(t, { a: 1, b: 2, c: 0 });
  assert.deepEqual([...bestSlotIds(t)], ["b"]);
  assert.equal(bestSlotIds(tally({ slots, participants: [] })).size, 0);
});

test("投票中の集計: 自分の保存済み回答を二重に数えず、現在の選択を反映する", () => {
  const ev = {
    slots: [{ id: "s1" }, { id: "s2" }] as never,
    participants: [
      { id: "me", name: "自分", answered: true, available: ["s1"] },
      { id: "p2", name: "B", answered: true, available: ["s1", "s2"] },
    ],
  };
  assert.deepEqual(tallyWithOwn(ev, "me", new Set(["s1"])), { s1: 2, s2: 1 });
  assert.deepEqual(tallyWithOwn(ev, "me", new Set(["s2"])), { s1: 1, s2: 2 });
  assert.deepEqual(tallyWithOwn(ev, "me", new Set()), { s1: 1, s2: 1 });
  // 未登録（ownId なし）は全員の保存済み回答＋現在の選択
  assert.deepEqual(tallyWithOwn(ev, null, new Set(["s2"])), { s1: 2, s2: 2 });
  assert.deepEqual([...bestSlotIds(tallyWithOwn(ev, "me", new Set(["s2"])))], ["s2"]);
});

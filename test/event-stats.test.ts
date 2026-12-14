import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { PURGE_SQL, SCHEMA, STATS_EVENT_UPSERT_SQL } from "../lib/schema.ts";

test("イベント統計: 状態の変化で更新し、イベントの削除・保存期間切れの後も最後の状態が残る", async () => {
  const db = await PGlite.create();
  await db.exec(SCHEMA);
  const day = 86400_000;
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
  const sid = "6f1c2a8e-3b4d-4c5e-8f9a-0b1c2d3e4f50";
  await db.query(
    `insert into events (id, admin_token_hash, title, duration_minutes, timezone, stats_id, created_at)
     values ('Ev0000000001', 'h', '秘密の会議', 90, 'Asia/Tokyo', $1, $2)`,
    [sid, at(100)],
  );
  for (const i of [0, 1, 2]) await db.query(`insert into slots (id, event_id, start_at, end_at) values ($1, 'Ev0000000001', $2, $2)`, [`s${i}`, at(96 - i)]);
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]);
  const row = async () => (await db.query<Record<string, unknown>>(`select * from stats_events`)).rows;
  assert.deepEqual((await row()).map((r) => [r.slots, r.voters, r.confirmed]), [[3, 0, false]]);

  // 名前のみの参加者は投票者に数えない。回答した参加者のみ
  await db.query(`insert into participants (id, event_id, name, edit_token_hash) values ('p1', 'Ev0000000001', '山田', 'h'), ('p2', 'Ev0000000001', '鈴木', 'h')`);
  await db.query(`insert into answers values ('p1', 's0', 'yes'), ('p1', 's1', 'no'), ('p1', 's2', 'no')`);
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]);
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]); // 再実行しても重複しない
  assert.deepEqual((await row()).map((r) => r.voters), [1]);

  // 確定（作成の2時間後）
  await db.query(`update events set status = 'confirmed', confirmed_slot_id = 's0', confirmed_at = created_at + interval '2 hours'`);
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]);

  await db.query("update events set status='open', confirmed_slot_id=null, confirmed_at=null");
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]);
  assert.deepEqual((await row()).map(r => [r.confirmed, r.confirm_minutes]), [[false, null]]);
  await db.query("update events set status='confirmed', confirmed_slot_id='s1', confirmed_at=created_at+interval '3 hours'");
  await db.query(STATS_EVENT_UPSERT_SQL, ["Ev0000000001"]);

  // 保存期間切れで削除されても統計は残る（確定済みの状態のまま）
  const deleted = await db.query(`${PURGE_SQL} returning e.id`);
  assert.equal(deleted.rows.length, 1);
  const rows = await row();
  assert.equal(rows.length, 1);
  assert.deepEqual(
    { ...rows[0], created_day: undefined, id: undefined },
    { id: undefined, created_day: undefined, duration_minutes: 90, all_day: false, slots: 3, voters: 1, confirmed: true, confirm_minutes: 180 },
  );
  // イベントID・名前・候補日時・参加者名は統計に含まれない
  const text = JSON.stringify(rows);
  for (const s of ["Ev0000000001", "秘密の会議", "山田", "s0"]) assert.ok(!text.includes(s), s);
  assert.deepEqual(Object.keys(rows[0]).sort(), ["all_day", "confirm_minutes", "confirmed", "created_day", "duration_minutes", "id", "slots", "voters"]);
  await db.close();
});

test("イベント統計: 統計IDのない旧イベントは推測で補完しない。既存DBにも列を追加できる", async () => {
  const db = await PGlite.create();
  // 旧スキーマ（stats_id 列なし）
  await db.exec(`create table events (
    id text primary key, admin_token_hash text not null unique, title text not null, description text not null default '',
    duration_minutes integer not null, timezone text not null, status text not null default 'open',
    confirmed_slot_id text, confirmed_at timestamptz, created_at timestamptz not null default now())`);
  await db.query(`insert into events (id, admin_token_hash, title, duration_minutes, timezone) values ('Old000000001', 'h', 't', 60, 'Asia/Tokyo')`);
  await db.exec(SCHEMA);
  await db.exec(SCHEMA); // 再適用しても失敗しない
  await db.query(STATS_EVENT_UPSERT_SQL, ["Old000000001"]);
  assert.equal((await db.query(`select * from stats_events`)).rows.length, 0);
  assert.equal((await db.query(`select * from events`)).rows.length, 1);
  await db.close();
});

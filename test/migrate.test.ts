import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { SCHEMA } from "../lib/schema.ts";

// メール通知の廃止前（participants.email あり）のスキーマ
const OLD_SCHEMA = `
create table events (
  id text primary key, admin_token_hash text not null unique, title text not null, description text not null default '',
  duration_minutes integer not null, timezone text not null,
  status text not null default 'open' check (status in ('open', 'confirmed')),
  confirmed_slot_id text, confirmed_at timestamptz, created_at timestamptz not null default now()
);
create table slots (id text primary key, event_id text not null references events(id) on delete cascade, start_at timestamptz not null, end_at timestamptz not null);
create table participants (
  id text primary key, event_id text not null references events(id) on delete cascade, name text not null, email text,
  edit_token_hash text not null, created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create table answers (
  participant_id text not null references participants(id) on delete cascade, slot_id text not null references slots(id) on delete cascade,
  value text not null check (value in ('yes', 'maybe', 'no')), primary key (participant_id, slot_id)
);
`;

const snapshot = async (db: PGlite) => ({
  events: (await db.query(`select id, title, description, status, confirmed_slot_id from events order by id`)).rows,
  slots: (await db.query(`select * from slots order by id`)).rows,
  participants: (await db.query(`select id, event_id, name, edit_token_hash, created_at, updated_at from participants order by id`)).rows,
  answers: (await db.query(`select * from answers order by participant_id, slot_id`)).rows,
});

test("旧スキーマの参加者のメールアドレスを削除し、他のデータは維持する", async () => {
  const db = await PGlite.create();
  await db.exec(OLD_SCHEMA);
  await db.exec(`
    insert into events (id, admin_token_hash, title, description, duration_minutes, timezone, status, confirmed_slot_id)
      values ('e1', 'h1', '定例', '議題', 60, 'Asia/Tokyo', 'confirmed', 's1'), ('e2', 'h2', '日程調整', '', 30, 'UTC', 'open', null);
    insert into slots values ('s1', 'e1', '2026-12-15T01:00:00Z', '2026-12-15T02:00:00Z'), ('s2', 'e2', '2026-12-16T01:00:00Z', '2026-12-16T01:30:00Z');
    insert into participants (id, event_id, name, email, edit_token_hash) values
      ('p1', 'e1', '佐藤', 'sato@example.com', 't1'), ('p2', 'e1', '鈴木', null, 't2'), ('p3', 'e2', '高橋', 'takahashi@example.com', 't3');
    insert into answers values ('p1', 's1', 'yes'), ('p2', 's1', 'maybe'), ('p3', 's2', 'no');
  `);
  const before = await snapshot(db);

  await db.exec(SCHEMA);
  const cols = await db.query(`select column_name from information_schema.columns where table_name = 'participants' and column_name = 'email'`);
  assert.equal(cols.rows.length, 0);
  assert.deepEqual(await snapshot(db), before);

  // 2回目以降の起動でも失敗せず、データは変わらない
  await db.exec(SCHEMA);
  assert.deepEqual(await snapshot(db), before);

  const migrated = await db.query(`select id, admin_token_hash, version, legacy_expires_at is not null as retained from events order by id`);
  assert.deepEqual(migrated.rows, [
    { id: "e1", admin_token_hash: "h1", version: 0, retained: true },
    { id: "e2", admin_token_hash: "h2", version: 0, retained: true },
  ]);
  await db.query(`insert into events (id, title, duration_minutes, timezone) values ('e3','新規',60,'UTC')`);
  assert.deepEqual((await db.query("select admin_token_hash, legacy_expires_at from events where id='e3'")).rows,
    [{ admin_token_hash: null, legacy_expires_at: null }]);

  // 移行後の登録（email 列なし）
  await db.query(`insert into participants (id, event_id, name, edit_token_hash) values ('p4', 'e2', '田中', 't4')`);
  const dump = JSON.stringify((await db.query(`select * from participants`)).rows);
  assert.equal(dump.includes("example.com"), false);
  await db.close();
});

test("新規DBには email 列を作らない", async () => {
  const db = await PGlite.create();
  await db.exec(SCHEMA);
  const cols = await db.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'participants' order by ordinal_position`);
  assert.deepEqual(cols.rows.map((r) => r.column_name), ["id", "event_id", "name", "edit_token_hash", "created_at", "updated_at", "revision"]);
  await db.close();
});

test("既存イベントには終日フラグをfalseで追加する", async () => {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = await PGlite.create();
  await db.exec(OLD_SCHEMA);
  await db.exec(SCHEMA);
  const cols = await db.query<{ column_name: string }>(`select column_name from information_schema.columns where table_name = 'events'`);
  assert.ok(cols.rows.some((r) => r.column_name === "all_day"));
  await db.query(`insert into events (id, admin_token_hash, title, duration_minutes, timezone) values ('a', 'a', 'a', 60, 'UTC')`);
  const row = await db.query<{ all_day: boolean }>(`select all_day from events where id = 'a'`);
  assert.equal(row.rows[0].all_day, false);
});

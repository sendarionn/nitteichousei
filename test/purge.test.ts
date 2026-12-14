import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { ACTIVE_EVENT, PURGE_SQL, SCHEMA } from "../lib/schema.ts";

test("保存期間切れの削除: 新規は作成から90日、旧イベントは従来の期限を維持", async () => {
  const db = await PGlite.create();
  await db.exec(SCHEMA);
  const day = 86400_000;
  const at = (daysAgo: number) => new Date(Date.now() - daysAgo * day).toISOString();
  const ev = async (id: string, slotDaysAgo: number[], confirmedIndex?: number) => {
    await db.query(`insert into events (id, admin_token_hash, title, duration_minutes, timezone, created_at) values ($1, $1, 't', 60, 'Asia/Tokyo', now() - interval '210 days')`, [id]);
    for (const [i, d] of slotDaysAgo.entries()) {
      await db.query(`insert into slots (id, event_id, start_at, end_at) values ($1, $2, $3, $3)`, [`${id}-${i}`, id, at(d)]);
    }
    await db.query(`insert into participants (id, event_id, name, edit_token_hash) values ($1, $2, 'p', 'h')`, [`${id}-p`, id]);
    await db.query(`insert into answers values ($1, $2, 'yes')`, [`${id}-p`, `${id}-0`]);
    if (confirmedIndex !== undefined) await db.query(`update events set status = 'confirmed', confirmed_slot_id = $1 where id = $2`, [`${id}-${confirmedIndex}`, id]);
  };
  await ev("old", [100, 95]); // 最終候補日が95日前 → 削除
  await ev("recent", [100, 80]); // 最終候補日が80日前 → 残す
  await ev("confirmedOld", [91, 10], 0); // 確定日が91日前 → 最終候補日に関係なく削除
  await ev("confirmedRecent", [200, 5], 1); // 確定日が5日前 → 残す
  await db.exec(SCHEMA);
  await db.exec(`update events set status='confirmed', confirmed_slot_id='recent-0' where id='recent';
    update events set status='open', confirmed_slot_id=null where id='confirmedOld';`);
  await db.exec(SCHEMA);
  await ev("newExpired", [-120]);
  await ev("newActive", [-120]);
  await db.exec(`update events set admin_token_hash=null, created_at=now()-interval '90 days' where id='newExpired';
    update events set admin_token_hash=null, created_at=now()-interval '89 days' where id='newActive';`);
  await db.exec(SCHEMA);
  const active = await db.query<{ id: string }>(`select id from events where ${ACTIVE_EVENT} order by id`);
  assert.deepEqual(active.rows.map(r => r.id), ["confirmedRecent", "newActive", "recent"]);
  const deleted = await db.query<{ id: string }>(`${PURGE_SQL} returning e.id`);
  assert.deepEqual(deleted.rows.map((r) => r.id).sort(), ["confirmedOld", "newExpired", "old"]);
  const left = await db.query<{ n: number }>(`select (select count(*)::int from slots) + (select count(*)::int from participants) + (select count(*)::int from answers) as n`);
  // 残る3イベントの候補5件・参加者3件・回答3件のみ（削除分は cascade で消える）
  assert.equal(left.rows[0].n, 11);
  await db.close();
});

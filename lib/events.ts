import "server-only";
import { db, type Query } from "./db.ts";
import { RETENTION_DAYS } from "./retention.ts";
import { PURGE_SQL } from "./schema.ts";
import { hashToken, newEventId, newRowId, newSecretToken, tokenMatches } from "./tokens.ts";
import { toParticipant, type PublicEvent, type StoredAnswer } from "./types.ts";
import type { NewEventInput, ParticipantInput } from "./validate.ts";

export class NotFoundError extends Error {}
export class ConflictError extends Error {}
export class ForbiddenError extends Error {}

type EventRow = {
  id: string;
  title: string;
  description: string;
  duration_minutes: number;
  timezone: string;
  status: "open" | "confirmed";
  confirmed_slot_id: string | null;
};

const iso = (v: unknown) => new Date(v as string | Date).toISOString();

// 保存期間: 最終候補日（確定後は開催日）の終了から90日で、候補・参加者・回答ごと削除する
// 定期実行は使わず、イベントの作成・表示のついでに、プロセスごと最大10分に1回まとめて削除する
const PURGE_INTERVAL_MS = 10 * 60_000;
const g = globalThis as unknown as { __lastPurge?: number };



export async function purgeExpired(force = false): Promise<number> {
  const now = Date.now();
  if (!force && g.__lastPurge && now - g.__lastPurge < PURGE_INTERVAL_MS) return 0;
  g.__lastPurge = now;
  const rows = await (await db()).query(`${PURGE_SQL} returning e.id`, [RETENTION_DAYS]);
  return rows.length;
}

function purgeInBackground() {
  purgeExpired().catch(() => (g.__lastPurge = undefined));
}

export async function createEvent(input: NewEventInput): Promise<{ id: string; adminToken: string }> {
  purgeInBackground();
  const id = newEventId();
  const adminToken = newSecretToken();
  const d = await db();
  await d.tx(async (q) => {
    await q(
      `insert into events (id, admin_token_hash, title, description, duration_minutes, timezone)
       values ($1, $2, $3, $4, $5, $6)`,
      [id, hashToken(adminToken), input.title, input.description, input.durationMinutes, input.timezone],
    );
    for (const s of input.starts) {
      const end = new Date(s.getTime() + input.durationMinutes * 60000);
      await q(`insert into slots (id, event_id, start_at, end_at) values ($1, $2, $3, $4)`, [
        newRowId(),
        id,
        s.toISOString(),
        end.toISOString(),
      ]);
    }
  });
  return { id, adminToken };
}

async function loadEvent(q: Query, row: EventRow): Promise<PublicEvent> {
  const slots = await q<{ id: string; start_at: string; end_at: string }>(
    `select id, start_at, end_at from slots where event_id = $1 order by start_at`,
    [row.id],
  );
  const participants = await q<{ id: string; name: string }>(
    `select id, name from participants where event_id = $1 order by created_at, id`,
    [row.id],
  );
  const answers = await q<{ participant_id: string; slot_id: string; value: StoredAnswer }>(
    `select a.participant_id, a.slot_id, a.value from answers a
     join participants p on p.id = a.participant_id where p.event_id = $1`,
    [row.id],
  );
  const rowsByP = new Map<string, { slot_id: string; value: StoredAnswer }[]>();
  for (const a of answers) {
    const list = rowsByP.get(a.participant_id) ?? [];
    list.push(a);
    rowsByP.set(a.participant_id, list);
  }
  return {
    id: row.id,
    title: row.title,
    description: row.description,
    durationMinutes: row.duration_minutes,
    timezone: row.timezone,
    status: row.status,
    confirmedSlotId: row.confirmed_slot_id,
    slots: slots.map((s) => ({ id: s.id, start: iso(s.start_at), end: iso(s.end_at) })),
    participants: participants.map((p) => toParticipant(p, rowsByP.get(p.id) ?? [])),
  };
}

const EVENT_COLS = `id, title, description, duration_minutes, timezone, status, confirmed_slot_id`;

export async function getPublicEvent(id: string): Promise<PublicEvent | null> {
  if (!/^[0-9A-Za-z]{12}$/.test(id)) return null;
  purgeInBackground();
  const d = await db();
  const [row] = await d.query<EventRow>(`select ${EVENT_COLS} from events where id = $1`, [id]);
  return row ? loadEvent(d.query, row) : null;
}

export async function getEventByAdminToken(token: string): Promise<(PublicEvent & { emailCount: number }) | null> {
  if (!/^[0-9A-Za-z]{32}$/.test(token)) return null;
  const d = await db();
  const [row] = await d.query<EventRow>(`select ${EVENT_COLS} from events where admin_token_hash = $1`, [hashToken(token)]);
  if (!row) return null;
  const ev = await loadEvent(d.query, row);
  const [c] = await d.query<{ n: number }>(
    `select count(*)::int as n from participants where event_id = $1 and email is not null`,
    [row.id],
  );
  return { ...ev, emailCount: c.n };
}

async function slotIdsOf(q: Query, eventId: string): Promise<string[]> {
  const rows = await q<{ id: string }>(`select id from slots where event_id = $1`, [eventId]);
  return rows.map((r) => r.id);
}

async function lockOpenEvent(q: Query, eventId: string) {
  const [ev] = await q<{ status: string }>(`select status from events where id = $1 for update`, [eventId]);
  if (!ev) throw new NotFoundError();
  if (ev.status !== "open") throw new ConflictError("日程が確定したため、回答を受け付けていません");
}

// 回答を全候補分（参加は yes、それ以外は no）で書き直す。行があることが「回答済み」を表す
async function writeAvailability(q: Query, eventId: string, participantId: string, available: string[]) {
  const yes = new Set(available);
  await q(`delete from answers where participant_id = $1`, [participantId]);
  for (const slotId of await slotIdsOf(q, eventId)) {
    await q(`insert into answers (participant_id, slot_id, value) values ($1, $2, $3)`, [
      participantId,
      slotId,
      yes.has(slotId) ? "yes" : "no",
    ]);
  }
}

export async function getSlotIds(eventId: string): Promise<string[]> {
  return slotIdsOf((await db()).query, eventId);
}

export const MAX_PARTICIPANTS = 200;

export async function addParticipant(eventId: string, input: ParticipantInput) {
  const id = newRowId();
  const editToken = newSecretToken();
  const d = await db();
  await d.tx(async (q) => {
    await lockOpenEvent(q, eventId);
    const [c] = await q<{ n: number }>(`select count(*)::int as n from participants where event_id = $1`, [eventId]);
    if (c.n >= MAX_PARTICIPANTS) throw new ConflictError(`参加者は${MAX_PARTICIPANTS}人までです`);
    await q(
      `insert into participants (id, event_id, name, email, edit_token_hash) values ($1, $2, $3, $4, $5)`,
      [id, eventId, input.name, input.email ?? null, hashToken(editToken)],
    );
    if (input.available) await writeAvailability(q, eventId, id, input.available);
  });
  return { participantId: id, editToken };
}

async function authParticipant(q: Query, eventId: string, participantId: string, token: string) {
  const [p] = await q<{ id: string; name: string; email: string | null; edit_token_hash: string }>(
    `select id, name, email, edit_token_hash from participants where id = $1 and event_id = $2`,
    [participantId, eventId],
  );
  if (!p) throw new NotFoundError();
  if (!token || !tokenMatches(token, p.edit_token_hash)) throw new ForbiddenError();
  return p;
}

export async function getOwnParticipant(eventId: string, participantId: string, token: string) {
  const d = await db();
  const p = await authParticipant(d.query, eventId, participantId, token);
  const rows = await d.query<{ slot_id: string; value: StoredAnswer }>(
    `select slot_id, value from answers where participant_id = $1`,
    [p.id],
  );
  const { answered, available } = toParticipant(p, rows);
  return { name: p.name, email: p.email, answered, available };
}

export async function updateParticipant(eventId: string, participantId: string, token: string, input: ParticipantInput) {
  const d = await db();
  await d.tx(async (q) => {
    await lockOpenEvent(q, eventId);
    await authParticipant(q, eventId, participantId, token);
    if (input.name !== undefined) await q(`update participants set name = $1 where id = $2`, [input.name, participantId]);
    if (input.email !== undefined) await q(`update participants set email = $1 where id = $2`, [input.email, participantId]);
    if (input.available) await writeAvailability(q, eventId, participantId, input.available);
    await q(`update participants set updated_at = now() where id = $1`, [participantId]);
  });
}

// 開催日時を確定する。確定済みなら ConflictError
export async function confirmEvent(adminToken: string, slotId: string) {
  if (!/^[0-9A-Za-z]{32}$/.test(adminToken)) throw new NotFoundError();
  const d = await db();
  return d.tx(async (q) => {
    const [ev] = await q<{ id: string; status: string }>(
      `select id, status from events where admin_token_hash = $1 for update`,
      [hashToken(adminToken)],
    );
    if (!ev) throw new NotFoundError();
    if (ev.status !== "open") throw new ConflictError("すでに日程が確定しています");
    const [slot] = await q(`select id from slots where id = $1 and event_id = $2`, [slotId, ev.id]);
    if (!slot) throw new NotFoundError();
    await q(`update events set status = 'confirmed', confirmed_slot_id = $1, confirmed_at = now() where id = $2`, [
      slotId,
      ev.id,
    ]);
    const recipients = await q<{ name: string; email: string }>(
      `select name, email from participants where event_id = $1 and email is not null order by created_at`,
      [ev.id],
    );
    return { eventId: ev.id, recipients };
  });
}

// 参加者本人による回答の削除（編集トークンで本人確認）。確定後も削除できる
export async function deleteParticipant(eventId: string, participantId: string, token: string) {
  const d = await db();
  await d.tx(async (q) => {
    await authParticipant(q, eventId, participantId, token);
    await q(`delete from participants where id = $1`, [participantId]);
  });
}

// 主催者によるイベントの削除（管理トークンで本人確認）。候補・参加者・回答もまとめて削除する
export async function deleteEvent(adminToken: string) {
  if (!/^[0-9A-Za-z]{32}$/.test(adminToken)) throw new NotFoundError();
  const d = await db();
  const rows = await d.query(`delete from events where admin_token_hash = $1 returning id`, [hashToken(adminToken)]);
  if (rows.length === 0) throw new NotFoundError();
}

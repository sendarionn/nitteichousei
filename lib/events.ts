import "server-only";
import { db, type Query } from "./db.ts";
import { hashToken, newEventId, newRowId, newSecretToken, tokenMatches } from "./tokens.ts";
import type { AnswerValue, PublicEvent } from "./types.ts";
import type { NewEventInput, ResponseInput } from "./validate.ts";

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

export async function createEvent(input: NewEventInput): Promise<{ id: string; adminToken: string }> {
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
  const answers = await q<{ participant_id: string; slot_id: string; value: AnswerValue }>(
    `select a.participant_id, a.slot_id, a.value from answers a
     join participants p on p.id = a.participant_id where p.event_id = $1`,
    [row.id],
  );
  const byP = new Map(participants.map((p) => [p.id, { id: p.id, name: p.name, answers: {} as Record<string, AnswerValue> }]));
  for (const a of answers) {
    const p = byP.get(a.participant_id);
    if (p) p.answers[a.slot_id] = a.value;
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
    participants: [...byP.values()],
  };
}

const EVENT_COLS = `id, title, description, duration_minutes, timezone, status, confirmed_slot_id`;

export async function getPublicEvent(id: string): Promise<PublicEvent | null> {
  if (!/^[0-9A-Za-z]{12}$/.test(id)) return null;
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

async function writeAnswers(q: Query, participantId: string, answers: Record<string, AnswerValue>) {
  await q(`delete from answers where participant_id = $1`, [participantId]);
  for (const [slotId, value] of Object.entries(answers)) {
    await q(`insert into answers (participant_id, slot_id, value) values ($1, $2, $3)`, [participantId, slotId, value]);
  }
}

export async function getSlotIds(eventId: string): Promise<string[]> {
  return slotIdsOf((await db()).query, eventId);
}

export async function addResponse(eventId: string, input: ResponseInput) {
  const id = newRowId();
  const editToken = newSecretToken();
  const d = await db();
  await d.tx(async (q) => {
    await lockOpenEvent(q, eventId);
    await q(
      `insert into participants (id, event_id, name, email, edit_token_hash) values ($1, $2, $3, $4, $5)`,
      [id, eventId, input.name, input.email, hashToken(editToken)],
    );
    await writeAnswers(q, id, input.answers);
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

export async function getOwnResponse(eventId: string, participantId: string, token: string) {
  const d = await db();
  const p = await authParticipant(d.query, eventId, participantId, token);
  const rows = await d.query<{ slot_id: string; value: AnswerValue }>(
    `select slot_id, value from answers where participant_id = $1`,
    [p.id],
  );
  return { name: p.name, email: p.email, answers: Object.fromEntries(rows.map((r) => [r.slot_id, r.value])) };
}

export async function updateResponse(eventId: string, participantId: string, token: string, input: ResponseInput) {
  const d = await db();
  await d.tx(async (q) => {
    await lockOpenEvent(q, eventId);
    await authParticipant(q, eventId, participantId, token);
    await q(`update participants set name = $1, email = $2, updated_at = now() where id = $3`, [
      input.name,
      input.email,
      participantId,
    ]);
    await writeAnswers(q, participantId, input.answers);
  });
}

// 開催日時を確定する。確定済みなら ConflictError
export async function confirmEvent(adminToken: string, slotId: string) {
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

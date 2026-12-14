import "server-only";
import { randomUUID } from "node:crypto";
import { db as connect, type Query } from "./db.ts";
import { RateLimitError } from "./rate-limit.ts";
import { ACTIVE_EVENT, PURGE_SQL, STATS_EVENT_UPSERT_SQL } from "./schema.ts";
import { hashToken, newEventId, newRowId, newSecretToken, tokenMatches } from "./tokens.ts";
import { toParticipant, type PublicEvent, type StoredAnswer } from "./types.ts";
import { EVENT_ID_RE, ROW_ID_RE, TOKEN_RE, type NewEventInput, type ParticipantInput } from "./validate.ts";
import { addDays, civilOf, zonedToUtc } from "./time.ts";

export class NotFoundError extends Error {}
export class ConflictError extends Error {}
export class ForbiddenError extends Error {}

type EventRow = {
  id: string;
  title: string;
  description: string;
  duration_minutes: number;
  all_day: boolean;
  timezone: string;
  status: "open" | "confirmed";
  version: number;
  confirmed_slot_id: string | null;
};

const iso = (v: unknown) => new Date(v as string | Date).toISOString();

// 保存期間: 期限に達したら、候補・参加者・回答ごと削除する
// 外部の定期実行は使わず、次の時点でまとめて削除する（プロセスごと最大10分に1回）
// - 起動・休止からの復帰後の最初のDBアクセス
// - その後のDBアクセスのついで
// - 起動中は6時間ごと
// 休止中は削除されないが、復帰時（最初のリクエスト）に削除してから応答する
const PURGE_INTERVAL_MS = 10 * 60_000;
const PURGE_TIMER_MS = 6 * 3600_000;
const g = globalThis as unknown as { __lastPurge?: number; __purgeTimer?: ReturnType<typeof setInterval>; __firstPurge?: Promise<unknown> };

export async function purgeExpired(force = false): Promise<number> {
  const now = Date.now();
  if (!force && g.__lastPurge && now - g.__lastPurge < PURGE_INTERVAL_MS) return 0;
  g.__lastPurge = now;
  const rows = await (await connect()).query(`${PURGE_SQL} returning e.id`);
  return rows.length;
}

function purgeInBackground() {
  purgeExpired().catch(() => (g.__lastPurge = undefined));
}

// イベント関連のDB処理の入口。期限切れのデータを返さないよう、起動後の最初の1回は削除を待ってから処理する
async function db() {
  if (!g.__firstPurge) {
    g.__firstPurge = purgeExpired(true).catch(() => {
      g.__lastPurge = undefined;
      g.__firstPurge = undefined;
    });
    g.__purgeTimer ??= setInterval(purgeInBackground, PURGE_TIMER_MS);
    g.__purgeTimer.unref?.();
  }
  await g.__firstPurge;
  purgeInBackground();
  return connect();
}

// 匿名のイベント統計（stats_events）を、イベントの現在の状態で更新する（同じトランザクション内）
// 削除の直前の状態（確定済みかどうか等）が統計に残る。統計の失敗では本来の処理を止めない（セーブポイントで切り離す）
async function refreshEventStats(q: Query, eventId: string) {
  try {
    await q("savepoint event_stats");
    await q(STATS_EVENT_UPSERT_SQL, [eventId]);
    await q("release savepoint event_stats");
  } catch (e) {
    await q("rollback to savepoint event_stats").catch(() => undefined);
    const name = (e as { name?: unknown })?.name;
    console.error(`[metrics] event stats failed: ${typeof name === "string" && /^[A-Za-z]{1,40}$/.test(name) ? name : "Error"}`);
  }
}

// DBに残る件数による上限。再起動・休止でメモリ上の回数制限が消えても有効
export const MAX_EVENTS_PER_HOUR = 200;
export const MAX_EVENTS_PER_DAY = 1000;
export const MAX_EVENTS_TOTAL = 20_000;
export const MAX_REGISTRATIONS_PER_10MIN = 100;

export async function createEvent(input: NewEventInput): Promise<{ id: string }> {
  const id = newEventId();
  const d = await db();
  await d.tx(async (q) => {
    const [c] = await q<{ h: number; d: number; total: number }>(
      `select count(*) filter (where created_at > now() - interval '1 hour')::int as h,
              count(*) filter (where created_at > now() - interval '1 day')::int as d,
              count(*)::int as total
       from events`,
    );
    if (c.h >= MAX_EVENTS_PER_HOUR || c.d >= MAX_EVENTS_PER_DAY || c.total >= MAX_EVENTS_TOTAL) throw new RateLimitError(3600);
    await q(
      `insert into events (id, title, description, duration_minutes, all_day, timezone, stats_id)
       values ($1, $2, $3, $4, $5, $6, $7)`,
      [id, input.title, input.description, input.durationMinutes, input.allDay, input.timezone, randomUUID()],
    );
    for (const s of input.starts) {
      const start = input.allDay ? zonedToUtc(civilOf(s, input.timezone), 0, 0, input.timezone) : s;
      const end = input.allDay
        ? zonedToUtc(addDays(civilOf(start, input.timezone), 1), 0, 0, input.timezone)
        : new Date(start.getTime() + input.durationMinutes * 60000);
      await q(`insert into slots (id, event_id, start_at, end_at) values ($1, $2, $3, $4)`, [
        newRowId(),
        id,
        start.toISOString(),
        end.toISOString(),
      ]);
    }
    await refreshEventStats(q, id);
  });
  return { id };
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
    allDay: row.all_day,
    timezone: row.timezone,
    status: row.status,
    version: row.version,
    confirmedSlotId: row.confirmed_slot_id,
    slots: slots.map((s) => ({ id: s.id, start: iso(s.start_at), end: iso(s.end_at) })),
    participants: participants.map((p) => toParticipant(p, rowsByP.get(p.id) ?? [])),
  };
}

const EVENT_COLS = `id, title, description, duration_minutes, all_day, timezone, status, confirmed_slot_id, version`;

export async function getPublicEvent(id: string): Promise<PublicEvent | null> {
  if (!EVENT_ID_RE.test(id)) return null;
  const d = await db();
  return d.tx(async (q) => {
    const [row] = await q<EventRow>(`select ${EVENT_COLS} from events where id = $1 and ${ACTIVE_EVENT} for share`, [id]);
    return row ? loadEvent(q, row) : null;
  });
}

export async function resolveLegacyToken(token: string) {
  if (!TOKEN_RE.test(token)) return null;
  const [row] = await (await db()).query<{ id: string }>(
    `select id from events where admin_token_hash = $1 and ${ACTIVE_EVENT}`, [hashToken(token)],
  );
  return row ?? null;
}

async function slotIdsOf(q: Query, eventId: string): Promise<string[]> {
  const rows = await q<{ id: string }>(`select id from slots where event_id = $1`, [eventId]);
  return rows.map((r) => r.id);
}

// 同じ行を先にロックしてから、表示時の日程の版を照合。解除後も古い操作は再利用できない。
async function lockEvent(q: Query, id: string, version: number, expected?: EventRow["status"]) {
  if (!EVENT_ID_RE.test(id)) throw new NotFoundError();
  const [ev] = await q<Pick<EventRow, "status" | "version">>(
    `select status, version from events where id = $1 and ${ACTIVE_EVENT} for update`, [id],
  );
  if (!ev) throw new NotFoundError();
  if (ev.version !== version || (expected && ev.status !== expected)) {
    throw new ConflictError("日程の状態が変わりました。ページを再読み込みしてください");
  }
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
  if (!EVENT_ID_RE.test(eventId)) throw new NotFoundError();
  const d = await db();
  if (!(await d.query(`select 1 from events where id = $1 and ${ACTIVE_EVENT}`, [eventId])).length) throw new NotFoundError();
  return slotIdsOf(d.query, eventId);
}

export const MAX_PARTICIPANTS = 200;

export async function addParticipant(eventId: string, input: ParticipantInput, version: number) {
  const id = newRowId();
  const editToken = newSecretToken();
  const d = await db();
  await d.tx(async (q) => {
    await lockEvent(q, eventId, version, "open");
    const [c] = await q<{ n: number; recent: number }>(
      `select count(*)::int as n, count(*) filter (where created_at > now() - interval '10 minutes')::int as recent
       from participants where event_id = $1`,
      [eventId],
    );
    if (c.n >= MAX_PARTICIPANTS) throw new ConflictError(`参加者は${MAX_PARTICIPANTS}人までです`);
    if (c.recent >= MAX_REGISTRATIONS_PER_10MIN) throw new RateLimitError(600);
    await q(
      `insert into participants (id, event_id, name, edit_token_hash) values ($1, $2, $3, $4)`,
      [id, eventId, input.name, hashToken(editToken)],
    );
    if (input.available) {
      await writeAvailability(q, eventId, id, input.available);
      await refreshEventStats(q, eventId);
    }
  });
  return { participantId: id, editToken };
}

async function authParticipant(q: Query, eventId: string, participantId: string, token: string, revision?: number) {
  if (!EVENT_ID_RE.test(eventId) || !ROW_ID_RE.test(participantId)) throw new NotFoundError();
  if (!TOKEN_RE.test(token)) throw new ForbiddenError();
  const [p] = await q<{ id: string; name: string; revision: number; edit_token_hash: string }>(
    `select id, name, revision, edit_token_hash from participants
     where id = $1 and event_id = $2 and exists (select 1 from events where id = $2 and ${ACTIVE_EVENT}) for share`,
    [participantId, eventId],
  );
  if (!p) throw new NotFoundError();
  if (!token || !tokenMatches(token, p.edit_token_hash)) throw new ForbiddenError();
  if (revision !== undefined && p.revision !== revision) {
    throw new ConflictError("この回答は別の画面で更新されました。再読み込みしてください");
  }
  return p;
}

export async function getOwnParticipant(eventId: string, participantId: string, token: string) {
  const d = await db();
  return d.tx(async (q) => {
    // 版と回答の組み合わせが読み取り中に変わらないようにする。
    const p = await authParticipant(q, eventId, participantId, token);
    const rows = await q<{ slot_id: string; value: StoredAnswer }>(
      `select slot_id, value from answers where participant_id = $1`, [p.id],
    );
    const { answered, available } = toParticipant(p, rows);
    return { name: p.name, revision: p.revision, answered, available };
  });
}

type WriteVersions = { version: number; revision: number };

// firstAnswer: 未回答だった参加者が初めて回答した（利用状況の投票者数に使う。編集では数えない）
export async function updateParticipant(eventId: string, participantId: string, token: string, input: ParticipantInput, { version, revision }: WriteVersions) {
  const d = await db();
  return d.tx(async (q) => {
    await lockEvent(q, eventId, version, "open");
    await authParticipant(q, eventId, participantId, token, revision);
    let firstAnswer = false;
    if (input.name !== undefined) await q(`update participants set name = $1 where id = $2`, [input.name, participantId]);
    if (input.available) {
      firstAnswer = (await q(`select 1 from answers where participant_id = $1 limit 1`, [participantId])).length === 0;
      await writeAvailability(q, eventId, participantId, input.available);
      await refreshEventStats(q, eventId);
    }
    await q(`update participants set updated_at = now(), revision = revision + 1 where id = $1`, [participantId]);
    return { firstAnswer, revision: revision + 1 };
  });
}

// null は確定解除。候補・回答・保存期限は変更しない。
export async function changeSchedule(id: string, version: number, slotId: string | null) {
  const d = await db();
  await d.tx(async (q) => {
    await lockEvent(q, id, version, slotId ? "open" : "confirmed");
    if (slotId && !(await q("select 1 from slots where id = $1 and event_id = $2", [slotId, id])).length) {
      throw new NotFoundError();
    }
    await q(
      `update events set status = $2, confirmed_slot_id = $3,
       confirmed_at = case when $3::text is null then null else clock_timestamp() end,
       version = version + 1 where id = $1`,
      [id, slotId ? "confirmed" : "open", slotId],
    );
    await refreshEventStats(q, id);
  });
}

// 参加者本人による回答の削除（編集トークンで本人確認）。確定後も削除できる
export async function deleteParticipant(eventId: string, participantId: string, token: string, { version, revision }: WriteVersions) {
  const d = await db();
  await d.tx(async (q) => {
    await lockEvent(q, eventId, version);
    await authParticipant(q, eventId, participantId, token, revision);
    await q(`delete from participants where id = $1`, [participantId]);
    await refreshEventStats(q, eventId);
  });
}

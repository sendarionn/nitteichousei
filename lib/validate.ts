import { civilOf, isValidTimeZone, zonedToUtc } from "./time.ts";

export class InputError extends Error {}

export const DURATION_STEP = 30;
export const DURATIONS = Array.from({ length: 480 / DURATION_STEP + 1 }, (_, i) => i * DURATION_STEP);
export const MAX_SLOTS = 100;
// 候補日時は作成時から1年先まで
export const MAX_FUTURE_MS = 365 * 24 * 3600_000;
function str(v: unknown, field: string, max: number, required: boolean): string {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string") throw new InputError(`${field}が不正です`);
  const s = v.trim();
  if (required && !s) throw new InputError(`${field}を入力してください`);
  if (s.length > max) throw new InputError(`${field}は${max}文字以内で入力してください`);
  return s;
}

// JSONの本文はオブジェクトのみ受け付ける（配列・null・数値などは400）
function obj(body: unknown): Record<string, unknown> {
  if (typeof body !== "object" || body === null || Array.isArray(body)) throw new InputError("リクエストが不正です");
  return body as Record<string, unknown>;
}

// ISO 8601 の日時（タイムゾーン指定あり）のみ受け付ける。"2026" や "Dec 15" のような曖昧な形式は拒否する
const ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;
export function parseIsoDate(v: unknown): Date | null {
  if (typeof v !== "string" || !ISO_RE.test(v)) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

// ID・トークンの形式（base62）。形式が違えばDBに問い合わせずに404・403にする
export const EVENT_ID_RE = /^[0-9A-Za-z]{12}$/;
export const ROW_ID_RE = /^[0-9A-Za-z]{16}$/;
export const TOKEN_RE = /^[0-9A-Za-z]{32}$/;

export type NewEventInput = {
  title: string;
  description: string;
  durationMinutes: number;
  allDay: boolean;
  timezone: string;
  starts: Date[];
};

export function parseNewEvent(body: unknown, now = new Date()): NewEventInput {
  const b = obj(body);
  const title = str(b.title, "イベント名", 100, true);
  const description = str(b.description, "説明", 2000, false);
  const durationMinutes = b.durationMinutes;
  if (typeof durationMinutes !== "number" || !DURATIONS.includes(durationMinutes)) throw new InputError("所要時間が不正です");
  const allDay = b.allDay === true;
  if (b.allDay !== undefined && typeof b.allDay !== "boolean") throw new InputError("終日の指定が不正です");
  if (!isValidTimeZone(b.timezone)) throw new InputError("タイムゾーンが不正です");
  if (!Array.isArray(b.starts) || b.starts.length === 0) throw new InputError("候補日時を1つ以上選択してください");
  if (b.starts.length > MAX_SLOTS) throw new InputError(`候補日時は${MAX_SLOTS}件までです`);
  const seen = new Set<number>();
  const starts: Date[] = [];
  for (const s of b.starts) {
    let d = parseIsoDate(s);
    if (!d) throw new InputError("候補日時が不正です");
    if (allDay) d = zonedToUtc(civilOf(d, b.timezone), 0, 0, b.timezone);
    if (d.getTime() < now.getTime() - 24 * 3600_000) throw new InputError("過去の日時は候補にできません");
    if (d.getTime() > now.getTime() + MAX_FUTURE_MS) throw new InputError("候補日時は1年先までにしてください");
    if (seen.has(d.getTime())) continue;
    seen.add(d.getTime());
    starts.push(d);
  }
  starts.sort((a, b) => a.getTime() - b.getTime());
  return { title, description, durationMinutes, allDay, timezone: b.timezone, starts };
}

// 参加者の登録・更新
// - name: 省略時は変更しない（登録時は必須）
// - available: 参加する候補IDの配列。省略時は回答を変更しない。[] は全候補に不参加
// メールアドレスは受け付けない。旧クライアントが email を送っても無視し、保存しない
export type ParticipantInput = {
  name?: string;
  available?: string[];
};

export function parseParticipant(body: unknown, slotIds: string[], creating: boolean): ParticipantInput {
  const b = obj(body);
  const out: ParticipantInput = {};
  if (creating || "name" in b) out.name = str(b.name, "名前", 50, true);
  if ("available" in b && b.available !== undefined) {
    if (!Array.isArray(b.available) || b.available.length > MAX_SLOTS) throw new InputError("回答が不正です");
    const valid = new Set(slotIds);
    const ids = new Set<string>();
    for (const id of b.available) {
      if (typeof id !== "string" || !valid.has(id)) throw new InputError("候補日時が不正です");
      ids.add(id);
    }
    out.available = [...ids];
  }
  return out;
}

// 利用状況の記録用の付加情報（真偽値のみ。それ以外の値は無視する）
export function parseMeta(body: unknown): { drag: boolean } {
  const m = (body as { meta?: unknown } | null)?.meta;
  return { drag: typeof m === "object" && m !== null && (m as { drag?: unknown }).drag === true };
}

// Google FreeBusy の取得期間
export const MAX_BUSY_RANGE_MS = 62 * 24 * 3600_000;
export function parseBusyRange(body: unknown): { min: Date; max: Date } {
  const b = obj(body);
  const min = parseIsoDate(b.timeMin);
  const max = parseIsoDate(b.timeMax);
  if (!min || !max || max <= min || max.getTime() - min.getTime() > MAX_BUSY_RANGE_MS) throw new InputError("期間が不正です");
  return { min, max };
}

// 確定する候補
export function parseConfirm(body: unknown): string {
  const b = obj(body);
  if (typeof b.slotId !== "string" || !ROW_ID_RE.test(b.slotId)) throw new InputError("確定する日時を選択してください");
  return b.slotId;
}

// 旧クライアントの回答は、まだ一度も状態遷移していないイベントのみ受け付ける。
export function writeVersions(req: Request) {
  return { version: readVersion(req.headers.get("x-event-version")), revision: readVersion(req.headers.get("x-response-revision")) };
}

function readVersion(header: string | null) {
  const v = header ?? "0";
  if (!/^\d{1,10}$/.test(v)) throw new InputError("更新番号が不正です");
  return Number(v);
}

export function parseSchedule(body: unknown) {
  const { action, version } = obj(body);
  if (typeof version !== "number" || !Number.isSafeInteger(version) || version < 0) throw new InputError("更新番号が不正です");
  if (action === "confirm") return { version, slotId: parseConfirm(body) };
  if (action === "reopen") return { version, slotId: null };
  throw new InputError("操作が不正です");
}

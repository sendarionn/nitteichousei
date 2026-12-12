import { isValidTimeZone } from "./time.ts";
import type { AnswerValue } from "./types.ts";

export class InputError extends Error {}

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
export const MAX_SLOTS = 100;

function str(v: unknown, field: string, max: number, required: boolean): string {
  if (v === undefined || v === null) v = "";
  if (typeof v !== "string") throw new InputError(`${field}が不正です`);
  const s = v.trim();
  if (required && !s) throw new InputError(`${field}を入力してください`);
  if (s.length > max) throw new InputError(`${field}は${max}文字以内で入力してください`);
  return s;
}

export type NewEventInput = {
  title: string;
  description: string;
  durationMinutes: number;
  timezone: string;
  starts: Date[];
};

export function parseNewEvent(body: unknown, now = new Date()): NewEventInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const title = str(b.title, "イベント名", 100, true);
  const description = str(b.description, "説明", 2000, false);
  const durationMinutes = Number(b.durationMinutes);
  if (!DURATIONS.includes(durationMinutes)) throw new InputError("所要時間が不正です");
  if (!isValidTimeZone(b.timezone)) throw new InputError("タイムゾーンが不正です");
  if (!Array.isArray(b.starts) || b.starts.length === 0) throw new InputError("候補日時を1つ以上選択してください");
  if (b.starts.length > MAX_SLOTS) throw new InputError(`候補日時は${MAX_SLOTS}件までです`);
  const seen = new Set<number>();
  const starts: Date[] = [];
  for (const s of b.starts) {
    const d = typeof s === "string" ? new Date(s) : new Date(NaN);
    if (Number.isNaN(d.getTime())) throw new InputError("候補日時が不正です");
    if (d.getTime() < now.getTime() - 24 * 3600_000) throw new InputError("過去の日時は候補にできません");
    if (seen.has(d.getTime())) continue;
    seen.add(d.getTime());
    starts.push(d);
  }
  starts.sort((a, b) => a.getTime() - b.getTime());
  return { title, description, durationMinutes, timezone: b.timezone, starts };
}

export type ResponseInput = {
  name: string;
  email: string | null;
  answers: Record<string, AnswerValue>;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseResponse(body: unknown, slotIds: string[]): ResponseInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const name = str(b.name, "名前", 50, true);
  const emailRaw = str(b.email, "メールアドレス", 254, false);
  if (emailRaw && !EMAIL_RE.test(emailRaw)) throw new InputError("メールアドレスの形式が正しくありません");
  const a = (b.answers ?? {}) as Record<string, unknown>;
  if (typeof a !== "object" || Array.isArray(a)) throw new InputError("回答が不正です");
  const answers: Record<string, AnswerValue> = {};
  for (const id of slotIds) {
    const v = a[id];
    if (v !== "yes" && v !== "maybe" && v !== "no") throw new InputError("すべての候補日時に回答してください");
    answers[id] = v;
  }
  return { name, email: emailRaw || null, answers };
}

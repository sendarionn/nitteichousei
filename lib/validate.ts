import { isValidTimeZone } from "./time.ts";

export class InputError extends Error {}

export const DURATIONS = [15, 30, 45, 60, 90, 120, 180, 240];
export const MAX_SLOTS = 100;
// イベント名を空欄で作成したときに保存する名前
export const DEFAULT_TITLE = "日程調整";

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
  const title = str(b.title, "イベント名", 100, false) || DEFAULT_TITLE;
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

// 参加者の登録・更新
// - name / email: 省略時は変更しない（登録時は name 必須）
// - available: 参加する候補IDの配列。省略時は回答を変更しない。[] は全候補に不参加
export type ParticipantInput = {
  name?: string;
  email?: string | null;
  available?: string[];
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// allowEmail が false（メール通知が無効）の場合、メールアドレスは受け取らず保存しない
export function parseParticipant(body: unknown, slotIds: string[], creating: boolean, allowEmail = true): ParticipantInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const out: ParticipantInput = {};
  if (creating || "name" in b) out.name = str(b.name, "名前", 50, true);
  if (!allowEmail) {
    if (creating) out.email = null;
  } else if (creating || "email" in b) {
    const e = str(b.email, "メールアドレス", 254, false);
    if (e && !EMAIL_RE.test(e)) throw new InputError("メールアドレスの形式が正しくありません");
    out.email = e || null;
  }
  if ("available" in b && b.available !== undefined) {
    if (!Array.isArray(b.available)) throw new InputError("回答が不正です");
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

// 回答は参加・不参加の2値
// DBの answers.value は互換性のため 'yes' | 'maybe' | 'no' を許容し、'yes' 以外（旧データの△を含む）を不参加として扱う
export type StoredAnswer = "yes" | "maybe" | "no";

export type Slot = { id: string; start: string; end: string };

export type PublicParticipant = {
  id: string;
  name: string;
  // 回答行が1件もない参加者は未回答（名前の登録のみ）
  answered: boolean;
  available: string[];
};

export type PublicEvent = {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  allDay: boolean;
  timezone: string;
  status: "open" | "confirmed";
  version: number;
  confirmedSlotId: string | null;
  slots: Slot[];
  participants: PublicParticipant[];
};

export type Busy = { start: string; end: string };

export function toParticipant(
  p: { id: string; name: string },
  rows: { slot_id: string; value: StoredAnswer }[],
): PublicParticipant {
  return {
    id: p.id,
    name: p.name,
    answered: rows.length > 0,
    available: rows.filter((r) => r.value === "yes").map((r) => r.slot_id),
  };
}

// 候補ごとの参加人数
export function tally(ev: Pick<PublicEvent, "slots" | "participants">): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of ev.slots) out[s.id] = 0;
  for (const p of ev.participants) for (const id of p.available) if (id in out) out[id]++;
  return out;
}

// 参加人数が最多の候補（0人のときはなし）
export function bestSlotIds(t: Record<string, number>): Set<string> {
  const max = Math.max(0, ...Object.values(t));
  return new Set(max > 0 ? Object.keys(t).filter((id) => t[id] === max) : []);
}

// 投票中の参加人数: 自分以外の保存済み回答＋自分の現在の選択
// 自分の保存済み回答（ownId）は除き、二重に数えない
export function tallyWithOwn(
  ev: Pick<PublicEvent, "slots" | "participants">,
  ownId: string | null,
  own: ReadonlySet<string>,
): Record<string, number> {
  const t = tally({ slots: ev.slots, participants: ev.participants.filter((p) => p.id !== ownId) });
  for (const id of own) if (id in t) t[id]++;
  return t;
}

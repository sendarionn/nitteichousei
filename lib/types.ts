export type AnswerValue = "yes" | "maybe" | "no";

export const ANSWER_LABEL: Record<AnswerValue, string> = { yes: "○", maybe: "△", no: "×" };
export const ANSWER_NAME: Record<AnswerValue, string> = { yes: "参加可", maybe: "未定", no: "参加不可" };

export type Slot = { id: string; start: string; end: string };

export type PublicParticipant = {
  id: string;
  name: string;
  answers: Record<string, AnswerValue>;
};

export type PublicEvent = {
  id: string;
  title: string;
  description: string;
  durationMinutes: number;
  timezone: string;
  status: "open" | "confirmed";
  confirmedSlotId: string | null;
  slots: Slot[];
  participants: PublicParticipant[];
};

export type Busy = { start: string; end: string };

export type SlotTally = { yes: number; maybe: number; no: number };

export function tally(ev: Pick<PublicEvent, "slots" | "participants">): Record<string, SlotTally> {
  const out: Record<string, SlotTally> = {};
  for (const s of ev.slots) out[s.id] = { yes: 0, maybe: 0, no: 0 };
  for (const p of ev.participants) {
    for (const [slotId, v] of Object.entries(p.answers)) if (out[slotId]) out[slotId][v]++;
  }
  return out;
}

// ○の数が最多の候補（○が0件のときはなし）。同数なら△の数で比較する
export function bestSlotIds(t: Record<string, SlotTally>): Set<string> {
  let best: SlotTally | null = null;
  for (const v of Object.values(t)) {
    if (v.yes === 0) continue;
    if (!best || v.yes > best.yes || (v.yes === best.yes && v.maybe > best.maybe)) best = v;
  }
  const ids = new Set<string>();
  if (!best) return ids;
  for (const [id, v] of Object.entries(t)) if (v.yes === best.yes && v.maybe === best.maybe) ids.add(id);
  return ids;
}

"use client";

import { useMemo, useState } from "react";
import { formatEventRange, formatTime } from "@/lib/time.ts";
import { bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { ResultsTable } from "./ResultsTable.tsx";
import { ViewSwitch } from "./ViewSwitch.tsx";
import { WeekCalendar } from "./WeekCalendar.tsx";
import { heatLevel } from "@/lib/range-select.ts";

// 投票状況（カレンダー・一覧表）と開催日時の確定。最多の候補を初期選択にするが、確定は主催者が行う
// 一覧表は閲覧専用で、管理権限では参加者の回答を編集しない
export function AdminPanel({ ev, token, onConfirmed }: { ev: PublicEvent; token: string; onConfirmed: () => void }) {
  const t = tally(ev);
  const best = bestSlotIds(t);
  const [selected, setSelected] = useState<string | null>(() => [...best][0] ?? null);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const google = useGoogle();
  // 一覧の「予定あり」は候補全体の期間、カレンダーは表示中の期間で取得する
  const range = useMemo(() => candidateRange(ev.slots), [ev.slots]);
  const busy = useBusy(google, range);
  const [viewRange, setViewRange] = useState<{ min: Date; max: Date } | null>(null);
  const viewBusy = useBusy(google, viewRange);
  const connected = google.status === "connected";

  async function confirm() {
    const slot = ev.slots.find((s) => s.id === selected);
    if (!slot) return setError("確定する日時を選択してください");
    setError(null);
    setWarning(null);
    setSubmitting(true);
    const when = formatEventRange(new Date(slot.start), new Date(slot.end), ev.timezone, ev.allDay);
    // 確定直前に最新の空き状況を取得する
    let conflict = false;
    if (connected) {
      const { min, max } = candidateRange([slot])!;
      const latest = await google.fetchBusy(min, max);
      conflict = latest ? isBusy(slot, latest) : false;
      if (conflict) setWarning(`${when} にGoogleカレンダーの予定があります`);
    }
    const msg =
      `${when} で確定します\n投票の受付を終了します` +
      (conflict ? "\n\nこの時間帯にGoogleカレンダーの予定があります" : "");
    if (!window.confirm(msg)) {
      setSubmitting(false);
      return;
    }
    try {
      const r = await fetch("/api/admin/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-admin-token": token },
        body: JSON.stringify({ slotId: slot.id }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "確定できませんでした");
      onConfirmed();
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  }

  return (
    <>
      <section className="phase-card">
        <h2 className="phase-title">投票状況</h2>
        <ViewSwitch
          page="admin"
          calendar={
            <WeekCalendar
              toolbar={<GoogleBar google={google} />}
              tz={ev.timezone}
              allDay={ev.allDay}
              initialDate={new Date(ev.slots[0].start)}
              busy={viewBusy}
              itemCountLabel="候補"
              onRangeChange={(min, max) => setViewRange({ min, max })}
              items={ev.slots.map((s) => ({
                key: s.id,
                start: new Date(s.start),
                end: new Date(s.end),
                text: ev.allDay ? "終日" : formatTime(new Date(s.start), ev.timezone),
                sub: `${t[s.id]}人${isBusy(s, viewBusy) ? "・予定あり" : ""}`,
                tone: s.id === selected ? "selected" : "candidate",
                heat: heatLevel(t[s.id], ev.participants.length),
                best: best.has(s.id),
                pressed: s.id === selected,
                ariaLabel: `${formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay)} 参加${t[s.id]}人${best.has(s.id) ? "、最多" : ""}を確定候補に選択`,
                onClick: () => setSelected(s.id),
              }))}
            />
          }
          table={<ResultsTable ev={ev} />}
        />
      </section>
      <section className="phase-card">
        <h2 className="phase-title">開催日時を確定</h2>
        <fieldset className="confirm-list">
          <legend className="visually-hidden">確定する日時</legend>
          {ev.slots.map((s) => (
            <label key={s.id} className={`confirm-row${selected === s.id ? " on" : ""}`}>
              <input type="radio" name="slot" checked={selected === s.id} onChange={() => setSelected(s.id)} />
              <span className="confirm-when">
                {best.has(s.id) && <span aria-label="最多">★ </span>}
                {formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay)}
                {connected && isBusy(s, busy) && <span className="tag tag-busy">予定あり</span>}
              </span>
              <span className="confirm-count">{t[s.id]}人</span>
            </label>
          ))}
        </fieldset>
        {warning && <p className="notice">{warning}</p>}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="primary" onClick={confirm} disabled={submitting || !selected}>
          {submitting ? "確定中…" : "確定"}
        </button>
      </section>
    </>
  );
}

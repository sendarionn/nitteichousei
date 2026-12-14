"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { formatEventRange } from "@/lib/time.ts";
import { bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { useBusy, type GoogleApi } from "./google.ts";

function useSchedule(ev: PublicEvent) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(slotId: string | null) {
    setSubmitting(true);
    setError(null);
    try {
      const r = await fetch(`/api/events/${ev.id}/schedule`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: slotId ? "confirm" : "reopen", slotId, version: ev.version }),
      });
      if (r.status === 409 || r.status === 404) router.refresh();
      if (!r.ok) {
        const result = await r.json();
        setError(result.error ?? "日程を更新できませんでした");
        setSubmitting(false);
        return;
      }
      router.refresh();
    } catch {
      setError("日程を更新できませんでした。再読み込みして確認してください");
      setSubmitting(false);
    }
  }
  return { error, setError, submitting, setSubmitting, submit };
}

export function ReopenSchedule({ ev }: { ev: PublicEvent }) {
  const { error, submitting, submit } = useSchedule(ev);
  function reopen() {
    if (window.confirm("確定を解除して投票を再開しますか？\n回答は残ります。各自のカレンダーに登録済みの予定は変更されません。")) {
      void submit(null);
    }
  }
  return (
    <div className="reopen">
      <button type="button" className="secondary" disabled={submitting} onClick={reopen}>
        {submitting ? "解除中…" : "確定を解除"}
      </button>
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}

// 投票の選択と独立したラジオボタン。人数は保存済みの回答だけを数える。
export function ConfirmSchedule({ ev, google, disabled }: { ev: PublicEvent; google: GoogleApi; disabled: boolean }) {
  const { error, setError, submitting, setSubmitting, submit } = useSchedule(ev);
  const t = tally(ev);
  const best = bestSlotIds(t);
  const [selected, setSelected] = useState<string | null>(() => [...best][0] ?? null);
  const [warning, setWarning] = useState<string | null>(null);
  const range = useMemo(() => candidateRange(ev.slots), [ev.slots]);
  const busy = useBusy(google, range);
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
    await submit(slot.id);
  }

  return (
    <section className="phase-card">
      <h2 className="phase-title">開催日時を確定</h2>
      <fieldset className="confirm-list" disabled={submitting}>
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
      <button type="button" className="primary" onClick={confirm} disabled={disabled || submitting || !selected}>
        {submitting ? "確定中…" : "確定"}
      </button>
    </section>
  );
}

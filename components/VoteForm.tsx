"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEventRange, formatTime } from "@/lib/time.ts";
import { bestSlotIds, tallyWithOwn, type PublicEvent } from "@/lib/types.ts";
import { isBusy } from "./candidateRange.ts";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { restoreVote } from "./creds.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { TrashIcon } from "./icons.tsx";
import { ResultsTable } from "./ResultsTable.tsx";
import { ViewSwitch } from "./ViewSwitch.tsx";
import { WeekCalendar } from "./WeekCalendar.tsx";
import type { CalRange } from "./WeekCalendar.tsx";
import { heatLevel, intersectsRange, rangeWindows } from "@/lib/range-select.ts";

type SaveState = "idle" | "saving" | "error";

async function errorOf(r: Response, fallback: string) {
  const j = await r.json().catch(() => ({}));
  return (j as { error?: string }).error ?? fallback;
}

export function VoteForm({ ev, origin }: { ev: PublicEvent; origin: string }) {
  const router = useRouter();
  // 同じページの再取得では、入力中の名前・自分の選択・登録用の候補を維持する。
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") router.refresh();
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router]);

  const [ready, setReady] = useState(false);
  const [ownId, setOwnId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [answered, setAnswered] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [drag, setDrag] = useState<CalRange | null>(null);
  const google = useGoogle();
  const [range, setRange] = useState<{ min: Date; max: Date } | null>(null);
  const busy = useBusy(google, range);
  const endpoint = `/api/events/${ev.id}/responses`;
  const identity = useRef<{ participantId: string; revision: number } | null>(null);
  const pending = useRef<{ name: string; available?: string[] } | null>(null);
  const inflight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const dragPending = useRef(false);
  const composing = useRef(false);

  useEffect(() => {
    let active = true;
    restoreVote(ev.id).then((own) => {
      if (!active) return;
      identity.current = own;
      setOwnId(own?.participantId ?? null);
      setName(own?.name ?? "");
      setSelected(new Set(own?.available));
      setAnswered(own?.answered ?? false);
      setReady(true);
    }).catch(() => {
      if (active) setError("回答を取得できませんでした。再読み込みしてください");
    });
    return () => { active = false; };
  }, [ev.id]);

  // 名前と回答を同じキューで扱い、初回登録中の変更も次の版に保存する。
  const flush = useCallback(async function send() {
    clearTimeout(timer.current);
    if (inflight.current || !pending.current || composing.current) return;
    const draft = pending.current;
    if (!draft.name.trim()) return;
    pending.current = null;
    inflight.current = true;
    const own = identity.current;
    const drag = dragPending.current;
    dragPending.current = false;
    setSave("saving");
    try {
      const r = await fetch(own ? `${endpoint}/${own.participantId}` : endpoint, {
        method: own ? "PUT" : "POST",
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          "x-event-version": String(ev.version),
          "x-response-revision": String(own?.revision ?? 0),
        },
        body: JSON.stringify({ ...draft, meta: { drag } }),
      });
      if (!r.ok) throw new Error(r.status === 403 ? "Cookieを有効にして再読み込みしてください" : await errorOf(r, "保存できませんでした"));
      const data = await r.json();
      const participantId = own?.participantId ?? data.participantId;
      identity.current = { participantId, revision: data.revision };
      setOwnId(participantId);
      if (!pending.current) {
        setSave("idle");
        router.refresh();
      }
    } catch (e) {
      pending.current ??= draft;
      dragPending.current ||= drag;
      setError(e instanceof TypeError ? "保存できませんでした" : (e as Error).message);
      setSave("error");
      return;
    } finally {
      inflight.current = false;
    }
    if (pending.current) void send();
  }, [endpoint, ev.version, router]);

  useEffect(() => {
    const leave = () => { if (document.hidden) void flush(); };
    document.addEventListener("visibilitychange", leave);
    return () => {
      document.removeEventListener("visibilitychange", leave);
      clearTimeout(timer.current);
    };
  }, [flush]);

  function queue(nextName: string, available: string[] | undefined, delay: number) {
    clearTimeout(timer.current);
    setError("");
    pending.current = { name: nextName, available };
    if (!nextName.trim()) {
      setSave("idle");
      return;
    }
    setSave("saving");
    if (!composing.current) timer.current = setTimeout(() => void flush(), delay);
  }

  function rename(value: string) {
    setName(value);
    queue(value, answered ? [...selected] : undefined, 650);
  }

  function choose(next: Set<string>) {
    setSelected(next);
    setAnswered(true);
    queue(name, [...next], 300);
  }

  async function removeOwn() {
    const own = identity.current;
    if (!own || inflight.current || !window.confirm("自分の回答を削除します。元に戻せません")) return;
    clearTimeout(timer.current);
    pending.current = null;
    setDeleting(true);
    setError("");
    try {
      const r = await fetch(`${endpoint}/${own.participantId}`, {
        method: "DELETE",
        headers: {
          "x-event-version": String(ev.version),
          "x-response-revision": String(own.revision),
        },
      });
      if (!r.ok) throw new Error(await errorOf(r, "削除できませんでした"));
      identity.current = null;
      setOwnId(null);
      setName("");
      setAnswered(false);
      setSelected(new Set());
      dragPending.current = false;
      setSave("idle");
      router.refresh();
    } catch (e) {
      setError(e instanceof TypeError ? "削除できませんでした" : (e as Error).message);
      setSave("idle");
    } finally {
      setDeleting(false);
    }
  }

  function toggle(slotId: string) {
    const next = new Set(selected);
    if (next.has(slotId)) next.delete(slotId);
    else next.add(slotId);
    choose(next);
  }

  function rangeSelection(r: CalRange) {
    const add = r.originKey !== null && !selected.has(r.originKey);
    const windows = rangeWindows(r, ev.timezone);
    const ids = ev.slots.filter((s) => intersectsRange(new Date(s.start).getTime(), new Date(s.end).getTime(), windows)).map((s) => s.id);
    return { add, ids };
  }

  function commitRange(r: CalRange) {
    const { add, ids } = rangeSelection(r);
    const next = new Set(selected);
    for (const id of ids) add ? next.add(id) : next.delete(id);
    if (ids.length > 0) dragPending.current = true;
    if (ids.length) choose(next);
    setDrag(null);
  }

  const counts = useMemo(() => tallyWithOwn(ev, ownId, selected), [ev, ownId, selected]);

  const connected = google.status === "connected";
  const best = bestSlotIds(counts);
  const declined = answered && selected.size === 0;
  const status = error || (!name.trim() && (answered || ownId) ? "名前を入力してください" : save === "saving" ? "保存中…" : "");

  return (
    <>
      <section className="phase-card">
        <h2 className="phase-title"><label htmlFor="name">名前</label></h2>
        <div className="vote-name">
          <input
            id="name"
            value={name}
            maxLength={50}
            autoComplete="name"
            disabled={!ready || deleting}
            onCompositionStart={() => { composing.current = true; }}
            onCompositionEnd={(e) => { composing.current = false; rename(e.currentTarget.value); }}
            onChange={(e) => rename(e.target.value)}
            onBlur={() => void flush()}
          />
          {ownId && (
            <button type="button" className="icon-button plain" aria-label="自分の回答を削除"
              onClick={removeOwn} disabled={deleting || save === "saving"}>
              <TrashIcon />
            </button>
          )}
        </div>
        {!ready && error && <p role="alert" className="error">{error}</p>}
      </section>
      <section className="phase-card" inert={!ready || deleting}>
        <h2 className="phase-title">参加できる日時を選択</h2>
        <ViewSwitch
          page="vote"
          calendar={
            <WeekCalendar
              toolbar={<GoogleBar google={google} />}
              tz={ev.timezone}
              allDay={ev.allDay}
              initialDate={new Date(ev.slots[0].start)}
              busy={busy}
              onRangeChange={(min, max) => setRange({ min, max })}
              onRangePreview={setDrag}
              onRangeCommit={commitRange}
              items={ev.slots.map((s) => {
                const on = selected.has(s.id);
                const preview = drag ? rangeSelection(drag) : null;
                const changing = preview?.ids.includes(s.id) && on !== preview.add;
                const count = counts[s.id];
                const conflict = connected && isBusy(s, busy);
                const when = formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay);
                return {
                  key: s.id,
                  start: new Date(s.start),
                  end: new Date(s.end),
                  text: ev.allDay ? "終日" : formatTime(new Date(s.start), ev.timezone),
                  sub: `${count}人${conflict ? "・予定あり" : ""}`,
                  tone: on ? "selected" : "candidate",
                  best: best.has(s.id),
                  heat: heatLevel(count, Math.max(ev.participants.length, ...Object.values(counts))),
                  preview: changing ? "change" : undefined,
                  pressed: on,
                  onClick: () => toggle(s.id),
                  ariaLabel: `${when} ${on ? "参加" : "不参加"}、${count}人参加${best.has(s.id) ? "、最多" : ""}${conflict ? "、予定あり" : ""}`,
                };
              })}
            />
          }
          table={
            <ResultsTable
              ev={ev}
              self={{ participantId: ownId, selected, answered, counts, onToggle: toggle }}
            />
          }
        />

        <div className="vote-status">
          {status && <span role="status" className={error ? "error" : undefined}>{status}</span>}
          {save === "error" && (
            <button type="button" className="link" onClick={() => void flush()}>
              再試行
            </button>
          )}
          <button type="button" className={declined ? "primary" : "secondary"} aria-pressed={declined} onClick={() => { if (!declined) choose(new Set()); }}>
            参加できる日時がない
          </button>
        </div>
      </section>

      <CalendarLinks ev={ev} origin={origin} counts={counts} google={google} />
    </>
  );
}

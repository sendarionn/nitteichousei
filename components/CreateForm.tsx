"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatDuration, formatRange, formatTime, overlaps } from "@/lib/time.ts";
import { DURATIONS, MAX_FUTURE_MS, MAX_SLOTS } from "@/lib/validate.ts";
import { intersectsRange, planAdd, rangeWindows, startsInRange } from "@/lib/range-select.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { TrashIcon } from "./icons.tsx";
import { WeekCalendar, type CalRange } from "./WeekCalendar.tsx";

const DRAFT_KEY = "nc:draft";
// 旧形式の下書きに含まれる description は読み捨てる
type Draft = { title?: string; duration?: number; starts?: string[] };

export function CreateForm() {
  const router = useRouter();
  const [tz, setTz] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [titleMissing, setTitleMissing] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const [duration, setDuration] = useState(60);
  const [starts, setStarts] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drag, setDrag] = useState<CalRange | null>(null);
  const [range, setRange] = useState<{ min: Date; max: Date } | null>(null);
  const google = useGoogle();
  const busy = useBusy(google, range);

  useEffect(() => {
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    // Google認証から戻ったときに入力内容を復元する
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (raw) {
      sessionStorage.removeItem(DRAFT_KEY);
      try {
        const d = JSON.parse(raw) as Draft;
        if (typeof d.title === "string") setTitle(d.title);
        if (typeof d.duration === "number" && DURATIONS.includes(d.duration)) setDuration(d.duration);
        if (Array.isArray(d.starts)) setStarts(d.starts.map((s) => new Date(s).getTime()).filter((t) => t > Date.now()));
      } catch {}
    }
  }, []);

  const saveDraft = () => {
    const d: Draft = { title, duration, starts: starts.map((t) => new Date(t).toISOString()) };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  };

  const ms = duration * 60000;
  const sorted = [...starts].sort((a, b) => a - b);

  function toggle(start: Date) {
    const t = start.getTime();
    const hit = starts.find((s) => t >= s && t < s + ms);
    if (hit !== undefined) {
      setStarts(starts.filter((s) => s !== hit));
      setMessage(null);
      return;
    }
    if (t > Date.now() + MAX_FUTURE_MS) {
      setMessage("候補日時は1年先まで選択できます");
      return;
    }
    if (starts.some((s) => overlaps(t, t + ms, s, s + ms))) {
      setMessage("既存の候補と重なるため追加できません");
      return;
    }
    setStarts([...starts, t]);
    setMessage(null);
  }

  function dragPlan(r: CalRange) {
    const windows = rangeWindows(r, tz!);
    if (r.originKey !== null) return { remove: starts.filter((t) => intersectsRange(t, t + ms, windows)), add: [] as number[] };
    return {
      remove: [] as number[],
      add: planAdd(starts, startsInRange(r, duration, tz!), ms, {
        now: Date.now(),
        maxFutureMs: MAX_FUTURE_MS,
        maxSlots: MAX_SLOTS,
      }).add,
    };
  }

  function commitRange(r: CalRange) {
    const p = dragPlan(r);
    setStarts(r.originKey !== null ? starts.filter((t) => !p.remove.includes(t)) : [...starts, ...p.add]);
    setDrag(null);
    setMessage(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setTitleMissing(true);
      titleRef.current?.focus();
      return setError("イベント名を入力してください");
    }
    if (starts.length === 0) return setError("候補日時を1つ以上選択してください");
    setSubmitting(true);
    try {
      const r = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          durationMinutes: duration,
          timezone: tz,
          starts: sorted.map((t) => new Date(t).toISOString()),
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "作成できませんでした");
      router.push(`/admin?created=1#${j.adminToken}`);
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <div className="field">
        <label className="label label-with-required" htmlFor="title">
          イベント名<span className="tag tag-required">必須</span>
        </label>
        <input
          id="title"
          ref={titleRef}
          value={title}
          maxLength={100}
          required
          aria-required="true"
          aria-invalid={titleMissing || undefined}
          onChange={(e) => {
            setTitle(e.target.value);
            if (titleMissing && e.target.value.trim()) {
              setTitleMissing(false);
              setError(null);
            }
          }}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="duration">
          所要時間
        </label>
        <select id="duration" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
          {DURATIONS.map((d) => (
            <option key={d} value={d}>
              {formatDuration(d)}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <span className="label">候補日時</span>
        <GoogleBar google={google} beforeLeave={saveDraft} />
        {tz && (
          <WeekCalendar
            tz={tz}
            busy={busy}
            onCellClick={toggle}
            onRangeChange={(min, max) => setRange({ min, max })}
            onRangePreview={setDrag}
            onRangeCommit={commitRange}
            items={(() => {
              const p = drag ? dragPlan(drag) : { add: [], remove: [] };
              return [
                ...sorted.map((t) => ({
              key: String(t),
              start: new Date(t),
              end: new Date(t + ms),
              text: `✓ ${formatTime(new Date(t), tz)}`,
              tone: "selected" as const,
              preview: p.remove.includes(t) ? ("remove" as const) : undefined,
              onClick: () => toggle(new Date(t)),
              ariaLabel: `${formatRange(new Date(t), new Date(t + ms), tz)} を候補から削除`,
                })),
                ...p.add.map((t) => ({
                  key: `ghost-${t}`,
                  start: new Date(t),
                  end: new Date(t + ms),
                  text: formatTime(new Date(t), tz),
                  tone: "ghost" as const,
                })),
              ];
            })()}
          />
        )}
        {message && <p className="notice">{message}</p>}
      </div>

      {tz && sorted.length > 0 && (
        <div className="field">
          <span className="label">選択中の候補（{sorted.length}件）</span>
          <ul className="slot-list">
            {sorted.map((t) => (
              <li key={t}>
                <span>{formatRange(new Date(t), new Date(t + ms), tz)}</span>
                <button
                  type="button"
                  className="icon-button plain"
                  aria-label={`${formatRange(new Date(t), new Date(t + ms), tz)} を削除`}
                  onClick={() => setStarts(starts.filter((s) => s !== t))}
                >
                  <TrashIcon />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={submitting}>
        {submitting ? "作成中…" : "作成"}
      </button>
    </form>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { formatDuration, formatRange, formatTime, overlaps } from "@/lib/time.ts";
import { DURATIONS } from "@/lib/validate.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { WeekCalendar } from "./WeekCalendar.tsx";

const DRAFT_KEY = "nc:draft";
type Draft = { title: string; description: string; duration: number; starts: string[] };

export function CreateForm() {
  const router = useRouter();
  const [tz, setTz] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [duration, setDuration] = useState(60);
  const [starts, setStarts] = useState<number[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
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
        setTitle(d.title);
        setDescription(d.description);
        setDuration(d.duration);
        setStarts(d.starts.map((s) => new Date(s).getTime()).filter((t) => t > Date.now()));
      } catch {}
    }
  }, []);

  const saveDraft = () => {
    const d: Draft = { title, description, duration, starts: starts.map((t) => new Date(t).toISOString()) };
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
    if (starts.some((s) => overlaps(t, t + ms, s, s + ms))) {
      setMessage("既存の候補と重なるため追加できません");
      return;
    }
    setStarts([...starts, t]);
    setMessage(null);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) return setError("イベント名を入力してください");
    if (starts.length === 0) return setError("候補日時を1つ以上選択してください");
    setSubmitting(true);
    try {
      const r = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          description,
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
        <label className="label" htmlFor="title">
          イベント名
        </label>
        <input id="title" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} required />
      </div>
      <div className="field">
        <label className="label" htmlFor="description">
          説明（任意）
        </label>
        <textarea id="description" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} />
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
        <p className="hint">カレンダーの開始時刻をクリックして追加、もう一度クリックで削除</p>
        <GoogleBar google={google} label="Googleカレンダーの予定を表示" beforeLeave={saveDraft} />
        {tz && (
          <WeekCalendar
            tz={tz}
            busy={busy}
            onCellClick={toggle}
            onRangeChange={(min, max) => setRange({ min, max })}
            items={sorted.map((t) => ({
              key: String(t),
              start: new Date(t),
              end: new Date(t + ms),
              text: `✓ ${formatTime(new Date(t), tz)}`,
              tone: "selected",
              onClick: () => toggle(new Date(t)),
              ariaLabel: `${formatRange(new Date(t), new Date(t + ms), tz)} を候補から削除`,
            }))}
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
                <button type="button" className="link" onClick={() => setStarts(starts.filter((s) => s !== t))}>
                  削除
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
        {submitting ? "作成中…" : "投票ページを作成"}
      </button>
    </form>
  );
}

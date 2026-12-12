"use client";

import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { formatRange, formatTime } from "@/lib/time.ts";
import { ANSWER_LABEL, ANSWER_NAME, type AnswerValue, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { CopyField } from "./CopyField.tsx";
import { clearCreds, editUrl, loadCreds, saveCreds, takeCredsFromHash, type Creds } from "./creds.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { WeekCalendar } from "./WeekCalendar.tsx";

const VALUES: AnswerValue[] = ["yes", "maybe", "no"];

export function VoteForm({ ev }: { ev: PublicEvent }) {
  const router = useRouter();
  const [creds, setCreds] = useState<Creds | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [answers, setAnswers] = useState<Record<string, AnswerValue>>({});
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const google = useGoogle();
  const range = useMemo(() => candidateRange(ev.slots), [ev.slots]);
  const busy = useBusy(google, range);
  const connected = google.status === "connected";

  useEffect(() => {
    const fromHash = takeCredsFromHash();
    if (fromHash) saveCreds(ev.id, fromHash);
    const c = fromHash ?? loadCreds(ev.id);
    if (!c) return;
    fetch(`/api/events/${ev.id}/responses/${c.participantId}`, { headers: { "x-edit-token": c.token } })
      .then(async (r) => {
        if (!r.ok) {
          clearCreds(ev.id);
          if (fromHash) setError("編集用URLが正しくありません");
          return;
        }
        const j = (await r.json()) as { name: string; email: string | null; answers: Record<string, AnswerValue> };
        setCreds(c);
        setName(j.name);
        setEmail(j.email ?? "");
        setAnswers(j.answers);
      })
      .catch(() => undefined);
  }, [ev.id]);

  function startNew() {
    clearCreds(ev.id);
    setCreds(null);
    setName("");
    setEmail("");
    setAnswers({});
    setSaved(false);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    if (!name.trim()) return setError("名前を入力してください");
    if (ev.slots.some((s) => !answers[s.id])) return setError("すべての候補日時に回答してください");
    setSubmitting(true);
    try {
      const body = JSON.stringify({ name, email, answers });
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      let r: Response;
      if (creds) {
        r = await fetch(`/api/events/${ev.id}/responses/${creds.participantId}`, {
          method: "PUT",
          headers: { ...headers, "x-edit-token": creds.token },
          body,
        });
      } else {
        r = await fetch(`/api/events/${ev.id}/responses`, { method: "POST", headers, body });
      }
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "保存できませんでした");
      if (!creds) {
        const c = { participantId: j.participantId, token: j.editToken };
        saveCreds(ev.id, c);
        setCreds(c);
      }
      setSaved(true);
      router.refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <section>
      <h2>{creds ? "回答を編集" : "回答する"}</h2>
      <GoogleBar google={google} label="Googleカレンダーの予定と重ねて表示" />
      {connected && (
        <WeekCalendar
          tz={ev.timezone}
          initialDate={new Date(ev.slots[0].start)}
          busy={busy}
          items={ev.slots.map((s) => ({
            key: s.id,
            start: new Date(s.start),
            end: new Date(s.end),
            text: `${answers[s.id] ? ANSWER_LABEL[answers[s.id]] : "候補"} ${formatTime(new Date(s.start), ev.timezone)}`,
            tone: "candidate",
          }))}
        />
      )}
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label className="label" htmlFor="name">
            名前
          </label>
          <input id="name" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </div>
        <div className="field">
          <label className="label" htmlFor="email">
            メールアドレス（任意）
          </label>
          <input
            id="email"
            type="email"
            value={email}
            maxLength={254}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="email"
          />
          <p className="hint">入力すると日程確定時に通知します。他の参加者には表示されません</p>
        </div>
        <fieldset className="answers">
          <legend className="label">各候補日時の回答</legend>
          {ev.slots.map((s) => {
            const when = formatRange(new Date(s.start), new Date(s.end), ev.timezone);
            return (
              <div key={s.id} className="answer-row" role="radiogroup" aria-label={when}>
                <span className="answer-when">
                  {when}
                  {connected && isBusy(s, busy) && <span className="tag tag-busy">予定あり</span>}
                </span>
                <span className="answer-buttons">
                  {VALUES.map((v) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={answers[s.id] === v}
                      aria-label={ANSWER_NAME[v]}
                      className={`answer-btn${answers[s.id] === v ? " on" : ""}`}
                      onClick={() => setAnswers({ ...answers, [s.id]: v })}
                    >
                      {ANSWER_LABEL[v]}
                    </button>
                  ))}
                </span>
              </div>
            );
          })}
        </fieldset>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="primary" disabled={submitting}>
            {submitting ? "保存中…" : creds ? "回答を更新" : "回答を送信"}
          </button>
          {creds && (
            <button type="button" className="link" onClick={startNew}>
              別の人として回答
            </button>
          )}
        </div>
      </form>
      {saved && creds && (
        <div className="done" role="status">
          <p>回答を保存しました</p>
          <CopyField
            label="回答の編集用URL"
            value={editUrl(ev.id, creds)}
            note="このブラウザでは自動で編集できます。別の端末から編集する場合に使います"
          />
        </div>
      )}
    </section>
  );
}

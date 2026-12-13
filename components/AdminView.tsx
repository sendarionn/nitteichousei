"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { formatDuration, formatEventRangeLong } from "@/lib/time.ts";
import type { PublicEvent } from "@/lib/types.ts";
import { AdminPanel } from "./AdminPanel.tsx";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { CopyField } from "./CopyField.tsx";
import { TrashIcon } from "./icons.tsx";
import { ResultsTable } from "./ResultsTable.tsx";
import { TzNote } from "./TzNote.tsx";

type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "deleted" }
  | { kind: "ok"; ev: PublicEvent };

function tokenFromHash(): string {
  const m = window.location.hash.match(/^#([0-9A-Za-z]{32})$/);
  return m ? m[1] : "";
}

export function AdminView() {
  const [token, setToken] = useState("");
  const [origin, setOrigin] = useState("");
  const [state, setState] = useState<State>({ kind: "loading" });
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async (t: string) => {
    if (!t) return setState({ kind: "missing" });
    try {
      const r = await fetch("/api/admin", { headers: { "x-admin-token": t }, cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (r.status === 404) return setState({ kind: "missing" });
      if (!r.ok) return setState({ kind: "error", message: j.error ?? "読み込めませんでした" });
      setState({ kind: "ok", ev: j as PublicEvent });
    } catch {
      setState({ kind: "error", message: "読み込めませんでした。通信状態を確認してください" });
    }
  }, []);

  useEffect(() => {
    const t = tokenFromHash();
    setToken(t);
    setOrigin(window.location.origin);
    void load(t);
    const onHash = () => {
      const nt = tokenFromHash();
      setToken(nt);
      void load(nt);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, [load]);

  async function remove() {
    if (state.kind !== "ok") return;
    if (!window.confirm(`「${state.ev.title}」を削除します\n候補日時・参加者の回答もすべて削除され、元に戻せません`)) return;
    setDeleting(true);
    try {
      const r = await fetch("/api/admin", { method: "DELETE", headers: { "x-admin-token": token } });
      if (!r.ok) throw new Error();
      setState({ kind: "deleted" });
    } catch {
      setDeleting(false);
      window.alert("削除できませんでした。しばらく待ってからやり直してください");
    }
  }

  if (state.kind === "loading") return <p className="muted">読み込み中…</p>;
  if (state.kind === "missing")
    return (
      <>
        <h1>イベントが見つかりません</h1>
        <p>管理URLを確認してください。削除されたイベントは表示できません</p>
        <p>
          <Link href="/">イベントを作成</Link>
        </p>
      </>
    );
  if (state.kind === "error")
    return (
      <>
        <h1>管理ページを表示できません</h1>
        <p className="error" role="alert">
          {state.message}
        </p>
        <button type="button" className="secondary" onClick={() => void load(token)}>
          再読み込み
        </button>
      </>
    );
  if (state.kind === "deleted")
    return (
      <>
        <h1>イベントを削除しました</h1>
        <p>
          <Link href="/">イベントを作成</Link>
        </p>
      </>
    );

  const ev = state.ev;
  const slot = confirmedSlot(ev);
  return (
    <>
      <p className="eyebrow">管理ページ</p>
      <h1>{ev.title}</h1>
      <p className="meta">所要時間 {ev.allDay ? "終日" : formatDuration(ev.durationMinutes)}</p>
      <TzNote tz={ev.timezone} />

      <div className="event-phases">
        <section className="phase-card">
          <h2 className="phase-title">投票URL（共有用）</h2>
          <CopyField label="投票URL（共有用）" value={`${origin}/e/${ev.id}`} />
        </section>
        <section className="phase-card">
          <h2 className="phase-title">管理URL（非公開）</h2>
          <CopyField
            label="管理URL（非公開）"
            value={`${origin}/admin#${token}`}
            note="再表示できないため控えてください。知っている人は誰でも確定・削除できます"
          />
        </section>

        {ev.status === "confirmed" && slot ? (
          <>
            <section className="phase-card confirmed">
              <h2 className="phase-title">開催日時（確定）</h2>
              <p className="confirmed-when">{formatEventRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone, ev.allDay)}</p>
            </section>
            <CalendarLinks links={calendarLinks(ev, origin)} source="admin" />
            <section className="phase-card">
              <h2 className="phase-title">投票結果</h2>
              <ResultsTable ev={ev} />
            </section>
          </>
        ) : (
          <AdminPanel ev={ev} token={token} onConfirmed={() => void load(token)} />
        )}
      </div>
      <section className="danger-zone">
        <button type="button" className="secondary icon-text" onClick={remove} disabled={deleting}>
          <TrashIcon />
          {deleting ? "削除中…" : "イベントを削除"}
        </button>
      </section>
    </>
  );
}

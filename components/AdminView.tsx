"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { calendarLinks, confirmedSlot } from "@/lib/confirmed.ts";
import { formatDuration, formatRangeLong } from "@/lib/time.ts";
import type { PublicEvent } from "@/lib/types.ts";
import { AdminPanel } from "./AdminPanel.tsx";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { CopyField } from "./CopyField.tsx";
import { ResultsTable } from "./ResultsTable.tsx";
import { TzNote } from "./TzNote.tsx";

type AdminEvent = PublicEvent & { emailCount: number; emailEnabled: boolean };
type State =
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "error"; message: string }
  | { kind: "deleted" }
  | { kind: "ok"; ev: AdminEvent };

function tokenFromHash(): string {
  const m = window.location.hash.match(/^#([0-9A-Za-z]{32})$/);
  return m ? m[1] : "";
}

export function AdminView() {
  const [token, setToken] = useState("");
  const [created, setCreated] = useState(false);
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
      setState({ kind: "ok", ev: j as AdminEvent });
    } catch {
      setState({ kind: "error", message: "読み込めませんでした。通信状態を確認してください" });
    }
  }, []);

  useEffect(() => {
    const t = tokenFromHash();
    setToken(t);
    setOrigin(window.location.origin);
    const url = new URL(window.location.href);
    if (url.searchParams.get("created") === "1") {
      setCreated(true);
      url.searchParams.delete("created");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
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
      <p className="eyebrow">主催者用管理ページ</p>
      <h1>{ev.title}</h1>
      {ev.description && <p className="description">{ev.description}</p>}
      <p className="meta">所要時間 {formatDuration(ev.durationMinutes)}</p>
      <TzNote tz={ev.timezone} />

      {created && <p className="done">投票ページを作成しました</p>}
      <section>
        <CopyField label="投票URL（参加者に共有）" value={`${origin}/e/${ev.id}`} />
        <CopyField
          label="管理URL（主催者のみ）"
          value={`${origin}/admin#${token}`}
          note="再表示できないため、ブックマークするか控えてください。知っている人は誰でも日程の確定やイベントの削除ができます"
        />
      </section>

      {ev.status === "confirmed" && slot ? (
        <>
          <section className="confirmed">
            <p className="label">開催日時（確定）</p>
            <p className="confirmed-when">{formatRangeLong(new Date(slot.start), new Date(slot.end), ev.timezone)}</p>
            <p className="muted">
              投票の受付を終了しました{ev.emailEnabled && ` ・ 通知対象 ${ev.emailCount}人`}
            </p>
          </section>
          <CalendarLinks links={calendarLinks(ev, origin)} />
          <section>
            <h2>投票結果</h2>
            <ResultsTable ev={ev} />
          </section>
        </>
      ) : (
        <>
          <section>
            <h2>投票結果</h2>
            <ResultsTable ev={ev} />
          </section>
          <AdminPanel ev={ev} token={token} onConfirmed={() => void load(token)} />
        </>
      )}

      <section>
        <h2>イベントの削除</h2>
        <p className="hint">候補日時・参加者の名前と回答をすべて削除します。元に戻せません</p>
        <button type="button" className="secondary" onClick={remove} disabled={deleting}>
          {deleting ? "削除中…" : "イベントを削除"}
        </button>
      </section>
    </>
  );
}

"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { formatEventRange, formatTime } from "@/lib/time.ts";
import { tallyWithOwn, type PublicEvent } from "@/lib/types.ts";
import { isBusy } from "./candidateRange.ts";
import { CalendarLinks } from "./CalendarLinks.tsx";
import { CopyField } from "./CopyField.tsx";
import { clearCreds, editUrl, loadCreds, saveCreds, takeCredsFromHash, type Creds } from "./creds.ts";
import { useBusy, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { TrashIcon } from "./icons.tsx";
import { ResultsTable } from "./ResultsTable.tsx";
import { ViewSwitch } from "./ViewSwitch.tsx";
import { WeekCalendar } from "./WeekCalendar.tsx";
import type { CalRange } from "./WeekCalendar.tsx";
import { heatLevel, intersectsRange, rangeWindows } from "@/lib/range-select.ts";

type SaveState = "idle" | "saving" | "saved" | "error";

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

  const [creds, setCreds] = useState<Creds | null>(null);
  const [registeredName, setRegisteredName] = useState("");
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [answered, setAnswered] = useState(false);
  const [save, setSave] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [busyAction, setBusyAction] = useState(false);
  const [drag, setDrag] = useState<CalRange | null>(null);
  const google = useGoogle();
  const [range, setRange] = useState<{ min: Date; max: Date } | null>(null);
  const busy = useBusy(google, range);

  // 自動保存は1件ずつ順に送り、最後の選択内容が必ず保存されるようにする
  const credsRef = useRef<Creds | null>(null);
  const pending = useRef<string[] | null>(null);
  const revision = useRef(0);
  const inflight = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // 利用状況: 前回の保存以降にドラッグで選択したかを保存リクエストに付ける（サーバーは初めての回答のときだけ数える）
  const dragPending = useRef(false);
  credsRef.current = creds;
  const dragMeta = () => (dragPending.current ? { meta: { drag: true } } : {});
  const dragSaved = (sent: object) => {
    if ("meta" in sent) dragPending.current = false;
  };

  const flush = useCallback(async () => {
    const c = credsRef.current;
    if (inflight.current || !pending.current || !c) return;
    const available = pending.current;
    pending.current = null;
    inflight.current = true;
    setSave("saving");
    const meta = dragMeta();
    try {
      const r = await fetch(`/api/events/${ev.id}/responses/${c.participantId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-event-version": String(ev.version),
          "x-response-revision": String(revision.current),
          "x-edit-token": c.token,
        },
        body: JSON.stringify({ available, ...meta }),
      });
      if (!r.ok) {
        // 日程または自分の回答が別の画面で更新された場合は上書きしない
        if (r.status === 409) {
          router.refresh();
          throw new Error(await errorOf(r, "保存できませんでした"));
        }
        throw new Error("保存できませんでした");
      }
      revision.current = (await r.json()).revision;
      setAnswered(true);
      dragSaved(meta);
      if (!pending.current) {
        setSave("saved");
        setSaveError(null);
        router.refresh();
      }
    } catch (e) {
      pending.current ??= available;
      setSave("error");
      setSaveError(e instanceof TypeError ? "保存できませんでした" : (e as Error).message);
      inflight.current = false;
      return;
    }
    inflight.current = false;
    if (pending.current) void flush();
  }, [ev.id, ev.version, router]);

  function queueSave(available: string[]) {
    setSave("saving");
    pending.current = available;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 300);
  }

  useEffect(() => {
    const fromHash = takeCredsFromHash();
    if (fromHash) saveCreds(ev.id, fromHash);
    const c = fromHash ?? loadCreds(ev.id);
    if (!c) return;
    const controller = new AbortController();
    fetch(`/api/events/${ev.id}/responses/${c.participantId}`, { signal: controller.signal, headers: { "x-edit-token": c.token } })
      .then(async (r) => {
        if (!r.ok) {
          if (r.status !== 403 && r.status !== 404) return;
          clearCreds(ev.id);
          if (fromHash) setFormError("編集用URLが正しくありません");
          return;
        }
        const j = (await r.json()) as { revision: number; name: string; answered: boolean; available: string[] };
        if (controller.signal.aborted) return;
        revision.current = j.revision;
        setCreds(c);
        setRegisteredName(j.name);
        setName(j.name);
        setSelected(new Set(j.available));
        setAnswered(j.answered);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [ev.id]);

  function toggle(slotId: string) {
    const next = new Set(selected);
    if (next.has(slotId)) next.delete(slotId);
    else next.add(slotId);
    setSelected(next);
    if (creds) queueSave([...next]);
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
    setSelected(next);
    setDrag(null);
    if (creds) queueSave([...next]);
  }

  function declineAll() {
    setSelected(new Set());
    if (creds) queueSave([]);
    else void register([]);
  }

  async function register(available?: string[]) {
    setFormError(null);
    if (!name.trim()) return setFormError("名前を入力してください");
    setBusyAction(true);
    try {
      const sel = available ?? [...selected];
      const answering = Boolean(available || sel.length > 0);
      const meta = answering && !available ? dragMeta() : {};
      const r = await fetch(`/api/events/${ev.id}/responses`, {
        method: "POST",
        headers: { "x-event-version": String(ev.version), "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          available: answering ? sel : undefined,
          ...meta,
        }),
      });
      if (r.status === 409) router.refresh();
      if (!r.ok) throw new Error(await errorOf(r, "登録できませんでした"));
      dragSaved(meta);
      const j = (await r.json()) as { participantId: string; editToken: string };
      const c = { participantId: j.participantId, token: j.editToken };
      revision.current = 0;
      saveCreds(ev.id, c);
      setCreds(c);
      setRegisteredName(name.trim());
      if (available || sel.length > 0) {
        setAnswered(true);
        setSave("saved");
      }
      router.refresh();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  }

  async function updateProfile() {
    if (!creds) return;
    setFormError(null);
    if (!name.trim()) return setFormError("名前を入力してください");
    setBusyAction(true);
    try {
      const r = await fetch(`/api/events/${ev.id}/responses/${creds.participantId}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "x-event-version": String(ev.version),
          "x-response-revision": String(revision.current),
          "x-edit-token": creds.token,
        },
        body: JSON.stringify({ name }),
      });
      if (r.status === 409) router.refresh();
      if (!r.ok) throw new Error(await errorOf(r, "保存できませんでした"));
      revision.current = (await r.json()).revision;
      setRegisteredName(name.trim());
      setProfileOpen(false);
      router.refresh();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  }

  async function removeOwn() {
    if (!creds) return;
    if (!window.confirm(`${registeredName} さんの回答を削除します。元に戻せません`)) return;
    setFormError(null);
    setBusyAction(true);
    try {
      const r = await fetch(`/api/events/${ev.id}/responses/${creds.participantId}`, {
        method: "DELETE",
        headers: {
          "x-event-version": String(ev.version),
          "x-response-revision": String(revision.current),
          "x-edit-token": creds.token,
        },
      });
      if (r.status === 409) router.refresh();
      if (!r.ok) throw new Error(await errorOf(r, "削除できませんでした"));
      startNew();
      router.refresh();
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusyAction(false);
    }
  }

  function startNew() {
    if (timer.current) clearTimeout(timer.current);
    pending.current = null;
    clearCreds(ev.id);
    setCreds(null);
    setRegisteredName("");
    setName("");
    setSelected(new Set());
    setAnswered(false);
    setSave("idle");
    setProfileOpen(false);
  }

  // 参加人数は、自分以外の保存済み回答＋自分の現在の選択（カレンダーと一覧表で共用）
  const ownId = creds?.participantId ?? null;
  const counts = useMemo(() => tallyWithOwn(ev, ownId, selected), [ev, ownId, selected]);

  const connected = google.status === "connected";
  const status = (() => {
    if (save === "saving") return "保存中…";
    if (save === "error") return saveError ?? "保存できませんでした";
    if (!creds) return selected.size > 0 ? `${selected.size}件選択中（未保存）` : null;
    if (answered && selected.size === 0) return "全候補に不参加";
    if (save === "saved") return `保存しました（参加 ${selected.size}件）`;
    if (!answered) return "未回答";
    return `参加 ${selected.size}件`;
  })();

  return (
    <>
      <section className="phase-card">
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
                  heat: heatLevel(count, Math.max(ev.participants.length, ...Object.values(counts))),
                  preview: changing ? "change" : undefined,
                  pressed: on,
                  onClick: () => toggle(s.id),
                  ariaLabel: `${when} ${on ? "参加" : "不参加"}、${count}人参加${conflict ? "、予定あり" : ""}`,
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
          <span role="status" data-save={save} className={save === "error" ? "error" : undefined}>
            {status}
          </span>
          {save === "error" && (
            <button type="button" className="link" onClick={() => void flush()}>
              再試行
            </button>
          )}
          <button type="button" className="secondary" onClick={declineAll} disabled={busyAction}>
            参加できる日時がない
          </button>
        </div>
      </section>

      {!creds || profileOpen ? (
        <form
          className="phase-card register"
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void (creds ? updateProfile() : register());
          }}
        >
          <h2 className="phase-title"><label htmlFor="name">名前</label></h2>
          <div className="field">
            <input id="name" value={name} maxLength={50} onChange={(e) => setName(e.target.value)} autoComplete="name" />
          </div>
          {formError && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
          <div className="actions">
            <button type="submit" className="primary" disabled={busyAction || save === "saving"}>
              {creds ? "保存" : "登録"}
            </button>
            {creds && (
              <button type="button" className="link" onClick={() => setProfileOpen(false)}>
                キャンセル
              </button>
            )}
          </div>
        </form>
      ) : (
        <section className="phase-card me">
          <h2 className="phase-title">自分の回答</h2>
          <div className="me-head">
            <p>
              <strong>{registeredName}</strong> さんとして回答中
            </p>
            <button type="button" className="icon-button plain" aria-label="自分の回答を削除" onClick={removeOwn} disabled={busyAction || save === "saving"}>
              <TrashIcon />
            </button>
          </div>
          <div className="actions">
            <button type="button" className="link" onClick={() => setProfileOpen(true)}>
              名前を変更
            </button>
            <button type="button" className="link" onClick={startNew}>
              別の人として回答
            </button>
          </div>
          <details>
            <summary>別の端末で編集</summary>
            <CopyField
              label="回答の編集用URL"
              value={editUrl(ev.id, creds)}
              note="知っている人は誰でもこの回答を編集・削除できます。他の人に共有しないでください"
            />
          </details>
          {formError && (
            <p className="error" role="alert">
              {formError}
            </p>
          )}
        </section>
      )}
      <CalendarLinks ev={ev} origin={origin} counts={counts} google={google} />
    </>
  );
}

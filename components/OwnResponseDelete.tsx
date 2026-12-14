"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { TrashIcon } from "./icons.tsx";
import { clearCreds, loadCreds, saveCreds, takeCredsFromHash, type Creds } from "./creds.ts";

// 日程確定後のページで、このブラウザ（または編集用URL）で回答した本人が自分の回答を削除する
export function OwnResponseDelete({ eventId, version }: { eventId: string; version: number }) {
  const router = useRouter();
  const [creds, setCreds] = useState<Creds | null>(null);
  const [revision, setRevision] = useState(0);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const fromHash = takeCredsFromHash();
    if (fromHash) saveCreds(eventId, fromHash);
    const c = fromHash ?? loadCreds(eventId);
    if (!c) return;
    fetch(`/api/events/${eventId}/responses/${c.participantId}`, { headers: { "x-edit-token": c.token } })
      .then(async (r) => {
        if (!r.ok) {
          if (r.status === 403 || r.status === 404) clearCreds(eventId);
          return;
        }
        const data = await r.json();
        setName(data.name);
        setRevision(data.revision);
        setCreds(c);
      })
      .catch(() => undefined);
  }, [eventId]);

  if (!creds) return null;

  async function remove() {
    if (!creds || !window.confirm(`${name} さんの回答を削除します。元に戻せません`)) return;
    setBusy(true);
    setError(null);
    try {
      const r = await fetch(`/api/events/${eventId}/responses/${creds.participantId}`, {
        method: "DELETE",
        headers: {
          "x-event-version": String(version),
          "x-response-revision": String(revision),
          "x-edit-token": creds.token,
        },
      });
      if (r.status === 409) router.refresh();
      if (!r.ok) throw new Error();
      clearCreds(eventId);
      setCreds(null);
      router.refresh();
    } catch {
      setError("削除できませんでした。しばらく待ってからやり直してください");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="me">
      <div className="me-head">
        <p>
          <strong>{name}</strong> さんとして回答済み
        </p>
        <button type="button" className="icon-button plain" aria-label="自分の回答を削除" onClick={remove} disabled={busy}>
          <TrashIcon />
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

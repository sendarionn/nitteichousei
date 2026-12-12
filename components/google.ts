"use client";

import { useCallback, useEffect, useState } from "react";
import type { Busy } from "@/lib/types.ts";

export type GoogleStatus = "loading" | "unconfigured" | "disconnected" | "connected";

// Google連携の状態。?google=denied|error で戻ってきた場合はメッセージを出す
export function useGoogle() {
  const [status, setStatus] = useState<GoogleStatus>("loading");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const flag = url.searchParams.get("google");
    if (flag) {
      setNotice(
        flag === "denied"
          ? "Googleカレンダーと連携しませんでした。手動で操作を続けられます"
          : "Googleカレンダーと連携できませんでした。手動で操作を続けられます",
      );
      url.searchParams.delete("google");
      window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    }
    fetch("/api/google/status")
      .then((r) => r.json())
      .then((j: { configured: boolean; connected: boolean }) =>
        setStatus(!j.configured ? "unconfigured" : j.connected ? "connected" : "disconnected"),
      )
      .catch(() => setStatus("unconfigured"));
  }, []);

  const connect = useCallback((beforeLeave?: () => void) => {
    beforeLeave?.();
    const returnTo = window.location.pathname + window.location.search;
    window.location.href = `/api/google/auth?returnTo=${encodeURIComponent(returnTo)}`;
  }, []);

  const disconnect = useCallback(async () => {
    await fetch("/api/google/disconnect", { method: "POST" }).catch(() => undefined);
    setStatus("disconnected");
  }, []);

  const fetchBusy = useCallback(async (timeMin: Date, timeMax: Date): Promise<Busy[] | null> => {
    try {
      const r = await fetch("/api/google/freebusy", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ timeMin: timeMin.toISOString(), timeMax: timeMax.toISOString() }),
      });
      if (r.status === 401) {
        setStatus("disconnected");
        setNotice("Googleカレンダーとの連携が切れました。再度連携するか、手動で操作を続けてください");
        return null;
      }
      if (!r.ok) throw new Error();
      return ((await r.json()) as { busy: Busy[] }).busy;
    } catch {
      setNotice("予定を取得できませんでした。手動で操作を続けられます");
      return null;
    }
  }, []);

  return { status, notice, connect, disconnect, fetchBusy };
}

export type GoogleApi = ReturnType<typeof useGoogle>;

// 表示中の期間の予定を取得する
export function useBusy(google: GoogleApi, range: { min: Date; max: Date } | null): Busy[] {
  const [busy, setBusy] = useState<Busy[]>([]);
  const key = range ? `${range.min.getTime()}-${range.max.getTime()}` : "";
  const { status, fetchBusy } = google;
  useEffect(() => {
    if (status !== "connected" || !range) {
      setBusy([]);
      return;
    }
    let alive = true;
    fetchBusy(range.min, range.max).then((b) => alive && setBusy(b ?? []));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, key, fetchBusy]);
  return busy;
}

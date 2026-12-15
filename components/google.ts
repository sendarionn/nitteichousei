"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Busy } from "@/lib/types.ts";
import { sendMetric } from "./metrics.ts";

export type GoogleStatus = "loading" | "unconfigured" | "disconnected" | "connected";

// Google連携の状態と認証からの復帰位置を管理する。
export function useGoogle() {
  const calendarPanel = useRef<HTMLDivElement>(null);
  const returning = useRef(false);
  const [status, setStatus] = useState<GoogleStatus>("loading");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const flag = url.searchParams.get("google");
    if (flag === "denied" || flag === "error") {
      setNotice(
        flag === "denied"
          ? "Googleカレンダーと連携しませんでした。手動で操作を続けられます"
          : "Googleカレンダーと連携できませんでした。手動で操作を続けられます",
      );
    }
    if (flag === "connected" || flag === "denied" || flag === "error") {
      returning.current = true;
      url.searchParams.delete("google");
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    }
    fetch("/api/google/status")
      .then((r) => r.json())
      .then((j: { configured: boolean; connected: boolean }) => {
        setStatus(!j.configured ? "unconfigured" : j.connected ? "connected" : "disconnected");
        // 利用状況: 連携できるカレンダーの表示ごとに、連携済みかを1回数える
        if (j.configured) sendMetric("google_view", j.connected ? "connected" : "disconnected");
      })
      .catch(() => setStatus("unconfigured"));
  }, []);

  // カレンダーと連携ボタンの描画後に一度だけパネルの先頭を表示する。
  useEffect(() => {
    if (!returning.current || status === "loading" || !calendarPanel.current) return;
    returning.current = false;
    calendarPanel.current.scrollIntoView({ block: "start", behavior: "instant" });
  }, [status]);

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

  return { calendarPanel, status, notice, connect, disconnect, fetchBusy };
}

export type GoogleApi = ReturnType<typeof useGoogle>;

export function useBusy(google: GoogleApi, range: { min: Date; max: Date } | null): Busy[] {
  return useBusyWindow(google, range)?.busy ?? [];
}

const DAY = 86400_000;
const MAX_RANGE = 60 * DAY; // FreeBusy API に送る期間の上限（サーバー側の上限は62日）

// 表示中の期間の予定を取得する
// - 取得済みの期間に収まる場合は再取得しない
// - 前後に7日の余裕を持たせ、隣接する期間は取得範囲を広げて1回で取る
// - 古いリクエストの応答で現在の表示を上書きしない
export function useBusyWindow(google: GoogleApi, range: { min: Date; max: Date } | null) {
  const [data, setData] = useState<{ from: number; to: number; busy: Busy[] } | null>(null);
  const dataRef = useRef(data);
  dataRef.current = data;
  const reqId = useRef(0);
  const { status, fetchBusy } = google;
  const min = range?.min.getTime() ?? 0;
  const max = range?.max.getTime() ?? 0;

  useEffect(() => {
    if (status !== "connected") {
      reqId.current++;
      setData(null);
      return;
    }
    if (!range) return;
    const cur = dataRef.current;
    if (cur && min >= cur.from && max <= cur.to) return;
    let from = min - 7 * DAY;
    let to = max + 7 * DAY;
    if (to - from > MAX_RANGE) {
      from = min;
      to = Math.min(max, min + MAX_RANGE);
    } else if (cur && Math.max(to, cur.to) - Math.min(from, cur.from) <= MAX_RANGE) {
      from = Math.min(from, cur.from);
      to = Math.max(to, cur.to);
    }
    const id = ++reqId.current;
    fetchBusy(new Date(from), new Date(to)).then((b) => {
      if (id === reqId.current && b) setData({ from, to, busy: b });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, min, max, fetchBusy]);

  return status === "connected" ? data : null;
}

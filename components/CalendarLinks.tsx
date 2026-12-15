"use client";

import { useEffect, useMemo, useRef } from "react";
import { googleCalendarUrl } from "@/lib/calendar-links.ts";
import { ResultsTable, type SelfRow } from "./ResultsTable.tsx";
import { bestSlotIds, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { useBusy, type GoogleApi, type useBusyWindow } from "./google.ts";
import { sendMetric } from "./metrics.ts";

type Props = {
  ev: PublicEvent;
  origin: string;
  self: SelfRow;
  google: GoogleApi;
  busyWindow: ReturnType<typeof useBusyWindow>;
};

export function CalendarLinks({ ev, origin, self, google, busyWindow }: Props) {
  const { counts } = self;
  const leaders = useMemo(() => {
    const best = bestSlotIds(counts);
    return ev.slots.filter((s) => best.has(s.id));
  }, [counts, ev.slots]);
  const slot = leaders.length === 1 ? leaders[0] : undefined;
  const range = useMemo(() => candidateRange(leaders), [leaders]);
  // 表示中のカレンダーで取得した範囲なら、登録候補用のリクエストを重ねない。
  const covered = range && busyWindow && range.min.getTime() >= busyWindow.from && range.max.getTime() <= busyWindow.to;
  const extraBusy = useBusy(google, covered ? null : range);
  const busy = covered ? busyWindow.busy : extraBusy;
  const viewed = useRef(false);
  const used = useRef(false);
  useEffect(() => {
    if (slot && !viewed.current) {
      viewed.current = true;
      sendMetric("cal_view", "vote");
    }
  }, [slot]);
  function count() {
    if (!used.current) {
      used.current = true;
      sendMetric("cal_used", "vote");
    }
    sendMetric("cal_add", "vote.google");
  }
  const href = slot && googleCalendarUrl({
    title: ev.title,
    description: ev.description,
    url: `${origin}/e/${ev.id}`,
    start: new Date(slot.start),
    end: new Date(slot.end),
    allDay: ev.allDay,
    timezone: ev.timezone,
  });
  return (
    <>
      <section className="phase-card">
        <h2 className="phase-title">集計結果を確認</h2>
        <ResultsTable
          ev={ev}
          self={self}
          targetId={slot?.id}
          busyIds={new Set(leaders.filter((s) => google.status === "connected" && isBusy(s, busy)).map((s) => s.id))}
        />
        {leaders.length === 0 && <p className="muted">まだ参加票がありません</p>}
      </section>
      {href && (
        <a className="primary cal-add" href={href} onClick={count} target="_blank" rel="noopener noreferrer">
          参加者が最多の候補を<wbr />Googleカレンダーに登録
        </a>
      )}
    </>
  );
}

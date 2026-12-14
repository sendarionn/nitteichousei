"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { googleCalendarUrl } from "@/lib/calendar-links.ts";
import { ResultsTable, type SelfRow } from "./ResultsTable.tsx";
import { bestSlotIds, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { useBusy, type GoogleApi } from "./google.ts";
import { sendMetric } from "./metrics.ts";

type Props = {
  ev: PublicEvent;
  origin: string;
  self: SelfRow;
  google: GoogleApi;
};

export function CalendarLinks({ ev, origin, self, google }: Props) {
  const { counts } = self;
  const [selected, setSelected] = useState<string>();
  const leaders = useMemo(() => {
    const best = bestSlotIds(counts);
    return ev.slots.filter((s) => best.has(s.id));
  }, [counts, ev.slots]);
  // 集計が変わった時も、リンク先は必ず現在の最多候補から決める。
  const slot = leaders.find((s) => s.id === selected) ?? leaders[0];
  const range = useMemo(() => candidateRange(leaders), [leaders]);
  const busy = useBusy(google, range);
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
      <ResultsTable
        ev={ev}
        self={self}
        targetId={slot?.id}
        onTargetChange={setSelected}
        busyIds={new Set(leaders.filter((s) => google.status === "connected" && isBusy(s, busy)).map((s) => s.id))}
      />
      {href ? (
        <a className="primary cal-add" href={href} onClick={count} target="_blank" rel="noopener noreferrer">
          Googleカレンダーに追加
        </a>
      ) : (
        <p className="muted">まだ参加票がありません</p>
      )}
    </>
  );
}

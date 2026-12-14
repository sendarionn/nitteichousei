"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { googleCalendarUrl } from "@/lib/calendar-links.ts";
import { formatEventRange } from "@/lib/time.ts";
import { bestSlotIds, type PublicEvent } from "@/lib/types.ts";
import { candidateRange, isBusy } from "./candidateRange.ts";
import { useBusy, type GoogleApi } from "./google.ts";
import { sendMetric } from "./metrics.ts";

type Props = {
  ev: PublicEvent;
  origin: string;
  counts: Record<string, number>;
  google: GoogleApi;
};

export function CalendarLinks({ ev, origin, counts, google }: Props) {
  const [selected, setSelected] = useState(ev.slots[0]?.id);
  const slot = ev.slots.find((s) => s.id === selected);
  const best = bestSlotIds(counts);
  const range = useMemo(() => candidateRange(ev.slots), [ev.slots]);
  const busy = useBusy(google, range);
  const used = useRef(false);
  useEffect(() => {
    sendMetric("cal_view", "vote");
  }, []);
  function count() {
    if (!used.current) {
      used.current = true;
      sendMetric("cal_used", "vote");
    }
    sendMetric("cal_add", "vote.google");
  }
  if (!slot) return null;
  const href = googleCalendarUrl({
    title: ev.title,
    description: ev.description,
    url: `${origin}/e/${ev.id}`,
    start: new Date(slot.start),
    end: new Date(slot.end),
    allDay: ev.allDay,
    timezone: ev.timezone,
  });
  return (
    <section className="phase-card">
      <h2 className="phase-title">カレンダーに登録</h2>
      <fieldset className="calendar-choice-list">
        <legend className="visually-hidden">Googleカレンダーに追加する日時</legend>
        {ev.slots.map((s) => (
          <label key={s.id} className={`calendar-choice-row${selected === s.id ? " on" : ""}`}>
            <input type="radio" name="calendar-slot" checked={selected === s.id} onChange={() => setSelected(s.id)} />
            <span className="calendar-choice-when">
              {formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay)}
              {google.status === "connected" && isBusy(s, busy) && <span className="tag tag-busy">予定あり</span>}
            </span>
            <span className={best.has(s.id) ? "best-count" : "calendar-choice-count"}>
              {best.has(s.id) && <span className="visually-hidden">最多 </span>}
              {counts[s.id]}人
            </span>
          </label>
        ))}
      </fieldset>
      <a className="primary cal-add" href={href} onClick={count} target="_blank" rel="noopener noreferrer">
        Googleカレンダーに追加
      </a>
    </section>
  );
}

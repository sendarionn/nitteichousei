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
  if (!slot) {
    return (
      <section className="phase-card">
        <h2 className="phase-title">カレンダーに登録</h2>
        <p className="muted">まだ参加票がありません</p>
      </section>
    );
  }
  const Row = leaders.length > 1 ? "label" : "div";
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
      <h2 className="phase-title">カレンダーに登録（暫定）</h2>
      <fieldset className="calendar-choice-list">
        <legend className="visually-hidden">Googleカレンダーに追加する日時</legend>
        {leaders.map((s) => (
          <Row key={s.id} className={`calendar-choice-row${slot.id === s.id ? " on" : ""}`}>
            {leaders.length > 1 && (
              <input type="radio" name="calendar-slot" checked={slot.id === s.id} onChange={() => setSelected(s.id)} />
            )}
            <span className="calendar-choice-when">
              {formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay)}
              {google.status === "connected" && isBusy(s, busy) && <span className="tag tag-busy">予定あり</span>}
            </span>
            <span className="best-count">
              <span className="visually-hidden">最多 </span>
              {counts[s.id]}人
            </span>
          </Row>
        ))}
      </fieldset>
      <a className="primary cal-add" href={href} onClick={count} target="_blank" rel="noopener noreferrer">
        Googleカレンダーに追加
      </a>
    </section>
  );
}

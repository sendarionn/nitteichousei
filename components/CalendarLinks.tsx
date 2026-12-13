"use client";

import { useEffect, useRef } from "react";
import type { CalendarLinks as Links } from "@/lib/confirmed.ts";
import { sendMetric } from "./metrics.ts";

const attrs = (l: Links[number]) => (l.download ? { download: "" } : { target: "_blank", rel: "noopener noreferrer" });

// source: 表示している画面。利用状況として、表示ごとに「表示」と「1回以上押した」を1回ずつ、クリック数は押すたびに数える
export function CalendarLinks({ links, source }: { links: Links; source: "vote" | "admin" }) {
  const main = links.filter((l) => l.primary);
  const rest = links.filter((l) => !l.primary);
  const used = useRef(false);
  useEffect(() => {
    sendMetric("cal_view", source);
  }, [source]);
  const count = (l: Links[number]) => () => {
    if (!used.current) {
      used.current = true;
      sendMetric("cal_used", source);
    }
    sendMetric("cal_add", `${source}.${l.id}`);
  };
  return (
    <section className="phase-card">
      <h2 className="phase-title">カレンダーに登録</h2>
      {main.map((l) => (
        <a key={l.id} className="primary cal-add" href={l.href} onClick={count(l)} {...attrs(l)}>
          {l.label}
        </a>
      ))}
      <ul className="cal-links">
        {rest.map((l) => (
          <li key={l.id}>
            <a href={l.href} onClick={count(l)} {...attrs(l)}>
              {l.label}
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}

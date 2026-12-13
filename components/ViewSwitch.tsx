"use client";

import { useRef, useState } from "react";
import { sendMetric } from "./metrics.ts";

type View = "calendar" | "table";

// カレンダーと一覧表を同じ領域で切り替える
// 非表示側もDOMに残して配置を保ち、カレンダーの表示期間・スクロール位置を維持する
// metric: 一覧表への切り替えを利用状況として数える区分（ページ表示ごとに1回）
export function ViewSwitch({ calendar, table, metric }: { calendar: React.ReactNode; table: React.ReactNode; metric: "table.vote" | "table.admin" }) {
  const [view, setView] = useState<View>("calendar");
  const counted = useRef(false);
  const select = (v: View) => {
    setView(v);
    if (v === "table" && !counted.current) {
      counted.current = true;
      sendMetric("ui", metric);
    }
  };
  const tab = (v: View, label: string) => (
    <button type="button" className={view === v ? "on" : undefined} aria-pressed={view === v} onClick={() => select(v)}>
      {label}
    </button>
  );
  return (
    <div className="view-area">
      <div className="view-switch" role="group" aria-label="表示">
        {tab("calendar", "カレンダー")}
        {tab("table", "一覧表")}
      </div>
      <div className="view-pane">
        <div className={view === "calendar" ? undefined : "view-hidden"} inert={view !== "calendar"}>
          {calendar}
        </div>
        <div className={view === "table" ? undefined : "view-hidden"} inert={view !== "table"}>
          {table}
        </div>
      </div>
    </div>
  );
}

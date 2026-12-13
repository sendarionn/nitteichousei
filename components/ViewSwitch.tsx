"use client";

import { useState } from "react";

type View = "calendar" | "table";

// カレンダーと一覧表を同じ領域で切り替える
// 非表示側もDOMに残して配置を保ち、カレンダーの表示期間・スクロール位置を維持する
export function ViewSwitch({ calendar, table }: { calendar: React.ReactNode; table: React.ReactNode }) {
  const [view, setView] = useState<View>("calendar");
  const tab = (v: View, label: string) => (
    <button type="button" className={view === v ? "on" : undefined} aria-pressed={view === v} onClick={() => setView(v)}>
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

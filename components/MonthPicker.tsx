"use client";

import { useEffect, useRef, useState } from "react";
import { monthGrid } from "@/lib/calendar-nav.ts";
import { civilKey, formatDay, type CivilDate } from "@/lib/time.ts";

const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];

// 年月表示から開く日付選択。年と月を直接選び、日付を押すとその日を含む期間へ移動して閉じる
export function MonthPicker(props: {
  id: string;
  min: CivilDate; // これより前の日付は選べない（カレンダーの開始日）
  maxYear: number;
  today: CivilDate;
  viewFrom: CivilDate; // 表示中の期間（ハイライトする）
  viewTo: CivilDate;
  onPick: (d: CivilDate, detail: number) => void; // detail: クリック回数（キーボード操作は0）
  onClose: (restoreFocus: boolean) => void;
  toggleRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { min, maxYear, today, viewFrom, viewTo, onPick, onClose, toggleRef } = props;
  const [y, setY] = useState(viewFrom.y);
  const [m, setM] = useState(viewFrom.m);
  const ref = useRef<HTMLDivElement>(null);
  const minKey = civilKey(min);
  const fromKey = civilKey(viewFrom);
  const toKey = civilKey(viewTo);
  const todayKey = civilKey(today);

  // 開いたら表示中の日付（なければ選べる最初の日付）にフォーカスする
  useEffect(() => {
    const el = ref.current;
    (el?.querySelector<HTMLElement>("[aria-current]") ?? el?.querySelector<HTMLElement>(".mp-day:not(:disabled)"))?.focus();
  }, []);

  // 外側を押す・Escキーで閉じる
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !toggleRef.current?.contains(t)) onClose(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose(true);
    };
    document.addEventListener("pointerdown", down);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("keydown", key);
    };
  }, [onClose, toggleRef]);

  const years = Array.from({ length: Math.max(maxYear, y) - min.y + 1 }, (_, i) => min.y + i);
  return (
    <div className="month-picker" id={props.id} ref={ref} role="dialog" aria-label="日付を選択">
      <div className="mp-head">
        <select aria-label="年" value={y} onChange={(e) => setY(Number(e.target.value))}>
          {years.map((v) => (
            <option key={v} value={v}>
              {v}年
            </option>
          ))}
        </select>
        <select aria-label="月" value={m} onChange={(e) => setM(Number(e.target.value))}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((v) => (
            <option key={v} value={v}>
              {v}月
            </option>
          ))}
        </select>
      </div>
      <div className="mp-grid">
        {WEEKDAYS.map((w) => (
          <span key={w} className="mp-wd" aria-hidden>
            {w}
          </span>
        ))}
        {monthGrid(y, m).map((d) => {
          const key = civilKey(d);
          const inView = key >= fromKey && key <= toKey;
          const cls = `mp-day${d.m !== m ? " mp-out" : ""}${inView ? " mp-in-view" : ""}${key === todayKey ? " mp-today" : ""}`;
          return (
            <button
              key={key}
              type="button"
              className={cls}
              disabled={key < minKey}
              aria-current={inView ? "date" : undefined}
              aria-label={`${d.y}年${formatDay(d)}`}
              onClick={(e) => onPick(d, e.detail)}
            >
              {d.d}
            </button>
          );
        })}
      </div>
    </div>
  );
}

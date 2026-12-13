"use client";

import { useEffect, useRef, useState } from "react";
import { monthGrid, shiftMonth } from "@/lib/calendar-nav.ts";
import { civilKey, formatDay, type CivilDate } from "@/lib/time.ts";

const WEEKDAYS = ["月", "火", "水", "木", "金", "土", "日"];

// 年月表示から開く日付選択。矢印で1か月ずつ移動し、日付を押すとその日を含む期間へ移動して閉じる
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
  const [{ y, m }, setYm] = useState({ y: viewFrom.y, m: viewFrom.m });
  const ref = useRef<HTMLDivElement>(null);
  const prevRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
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

  // 開始日の月から、翌年と候補の最も遅い年のうち遅い方の12月まで
  const ym = y * 12 + m;
  const canPrev = ym > min.y * 12 + min.m;
  const canNext = ym < maxYear * 12 + 12;
  const move = (n: number) => {
    const next = shiftMonth(y, m, n);
    setYm(next);
    // 端に達して押したボタンが無効になったら、反対側の矢印へフォーカスを移す
    const v = next.y * 12 + next.m;
    if (n < 0 && v <= min.y * 12 + min.m) nextRef.current?.focus();
    if (n > 0 && v >= maxYear * 12 + 12) prevRef.current?.focus();
  };
  return (
    <div className="month-picker" id={props.id} ref={ref} role="dialog" aria-label="日付を選択">
      <div className="mp-head">
        <button ref={prevRef} type="button" className="mp-arrow" aria-label="前の月" disabled={!canPrev} onClick={() => move(-1)}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden focusable={false}>
            <path d="M10 3.5L5.5 8l4.5 4.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        <span className="mp-label" aria-live="polite">
          {y}年{m}月
        </span>
        <button ref={nextRef} type="button" className="mp-arrow" aria-label="次の月" disabled={!canNext} onClick={() => move(1)}>
          <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden focusable={false}>
            <path d="M6 3.5L10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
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

"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  civilKey,
  civilOf,
  formatDay,
  formatTime,
  weekdayOf,
  zonedToUtc,
  type CivilDate,
} from "@/lib/time.ts";
import type { Busy } from "@/lib/types.ts";

export type CalItem = {
  key: string;
  start: Date;
  end: Date;
  text: string;
  sub?: string;
  tone: "selected" | "candidate" | "best";
  pressed?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
};

const ROW = 22; // 30分あたりの高さ(px)
const STEP = 30;
const ROWS = (24 * 60) / STEP;
const INITIAL_HOUR = 8;

function useNarrow() {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(max-width: 640px)");
    const f = () => setNarrow(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, []);
  return narrow;
}

function startOfWeek(c: CivilDate): CivilDate {
  // 月曜始まり
  return addDays(c, -((weekdayOf(c) + 6) % 7));
}

export function WeekCalendar(props: {
  tz: string;
  initialDate?: Date;
  items: CalItem[];
  busy?: Busy[];
  onCellClick?: (start: Date) => void;
  onRangeChange?: (min: Date, max: Date) => void;
  itemCountLabel?: string;
}) {
  const { tz, items, busy = [], onCellClick, onRangeChange, itemCountLabel } = props;
  const narrow = useNarrow();
  const days = narrow ? 3 : 7;
  const [anchor, setAnchor] = useState<CivilDate>(() => civilOf(props.initialDate ?? new Date(), tz));
  const first = narrow ? anchor : startOfWeek(anchor);
  const dayList = useMemo(() => Array.from({ length: days }, (_, i) => addDays(first, i)), [first.y, first.m, first.d, days]); // eslint-disable-line react-hooks/exhaustive-deps
  const today = civilKey(civilOf(new Date(), tz));
  const scrollRef = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = INITIAL_HOUR * (60 / STEP) * ROW;
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);

  const rangeMin = zonedToUtc(dayList[0], 0, 0, tz);
  const rangeMax = zonedToUtc(addDays(dayList[dayList.length - 1], 1), 0, 0, tz);
  useEffect(() => {
    onRangeChange?.(rangeMin, rangeMax);
  }, [rangeMin.getTime(), rangeMax.getTime()]); // eslint-disable-line react-hooks/exhaustive-deps

  const move = (n: number) => setAnchor((a) => addDays(narrow ? a : startOfWeek(a), n));
  const monthLabel = `${dayList[0].y}年${dayList[0].m}月`;

  function blocks(day: CivilDate) {
    const dayStart = zonedToUtc(day, 0, 0, tz).getTime();
    const dayEnd = zonedToUtc(addDays(day, 1), 0, 0, tz).getTime();
    const px = (t: number) => ((Math.min(Math.max(t, dayStart), dayEnd) - dayStart) / 60000 / STEP) * ROW;
    const inDay = (s: number, e: number) => s < dayEnd && e > dayStart;
    return {
      busy: busy
        .map((b) => [new Date(b.start).getTime(), new Date(b.end).getTime()] as const)
        .filter(([s, e]) => inDay(s, e))
        .map(([s, e], i) => (
          <div key={`b${i}`} className="cal-busy" style={{ top: px(s), height: Math.max(px(e) - px(s), 4) }}>
            {px(e) - px(s) >= ROW && <span>予定あり</span>}
          </div>
        )),
      items: items
        .filter((it) => inDay(it.start.getTime(), it.end.getTime()))
        .map((it) => {
          const style = { top: px(it.start.getTime()), height: Math.max(px(it.end.getTime()) - px(it.start.getTime()), ROW) };
          const cls = `cal-item cal-${it.tone}`;
          const body = (
            <>
              <span className="cal-item-text">{it.text}</span>
              {it.sub && <span className="cal-item-sub">{it.sub}</span>}
            </>
          );
          return it.onClick ? (
            <button
              key={it.key}
              type="button"
              className={cls}
              style={style}
              onClick={it.onClick}
              aria-label={it.ariaLabel}
              aria-pressed={it.pressed}
            >
              {body}
            </button>
          ) : (
            <div key={it.key} className={cls} style={style} aria-label={it.ariaLabel}>
              {body}
            </div>
          );
        }),
    };
  }

  return (
    <div className="cal">
      <div className="cal-nav">
        <button type="button" className="secondary" onClick={() => move(-days)} aria-label="前の期間">
          ←
        </button>
        <button type="button" className="secondary" onClick={() => setAnchor(civilOf(new Date(), tz))}>
          今日
        </button>
        <button type="button" className="secondary" onClick={() => move(days)} aria-label="次の期間">
          →
        </button>
        <span className="cal-month">{monthLabel}</span>
        {itemCountLabel && items.length > 0 && (
          <span className="cal-count">
            この期間の{itemCountLabel} {items.filter((it) => it.start < rangeMax && it.end > rangeMin).length}件（全
            {items.length}件）
          </span>
        )}
      </div>
      <div className="cal-scroll" ref={scrollRef}>
        <div className="cal-grid" style={{ gridTemplateColumns: `2.75rem repeat(${days}, minmax(0, 1fr))` }}>
          <div className="cal-head cal-corner" />
          {dayList.map((d) => (
            <div key={civilKey(d)} className={`cal-head${civilKey(d) === today ? " cal-today" : ""}`}>
              {formatDay(d)}
            </div>
          ))}
          <div className="cal-times" style={{ height: ROWS * ROW }}>
            {Array.from({ length: 24 }, (_, h) => (
              <div key={h} className="cal-time" style={{ top: h * 2 * ROW }}>
                {h > 0 ? `${h}:00` : ""}
              </div>
            ))}
          </div>
          {dayList.map((d) => {
            const b = blocks(d);
            return (
              <div key={civilKey(d)} className="cal-day" style={{ height: ROWS * ROW }}>
                {Array.from({ length: ROWS }, (_, i) => {
                  const start = zonedToUtc(d, Math.floor((i * STEP) / 60), (i * STEP) % 60, tz);
                  const cls = `cal-cell${i % 2 === 1 ? " cal-half" : ""}`;
                  if (!onCellClick) return <div key={i} className={cls} style={{ height: ROW }} />;
                  const past = start.getTime() < now;
                  return (
                    <button
                      key={i}
                      type="button"
                      className={cls}
                      style={{ height: ROW }}
                      disabled={past}
                      onClick={() => onCellClick(start)}
                      aria-label={`${formatDay(d)} ${formatTime(start, tz)}`}
                    />
                  );
                })}
                {b.busy}
                {b.items}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

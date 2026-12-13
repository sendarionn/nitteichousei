"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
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
import { googleCalendarDayUrl } from "@/lib/calendar-links.ts";
import { normalizeRect, rectToRange, type CellPos, type CellRect, type DayRange } from "@/lib/range-select.ts";
import { alignIndex, startOfWeek } from "@/lib/calendar-nav.ts";
import { MonthPicker } from "./MonthPicker.tsx";

export type CalItem = {
  key: string;
  start: Date;
  end: Date;
  text: string;
  sub?: string;
  // ghost: 範囲選択中に追加される予定の候補
  tone: "selected" | "candidate" | "ghost";
  // 参加人数が最多の候補。時刻の位置を動かさない右上の★で示す
  best?: boolean;
  // 参加人数の濃淡（0〜4）。指定すると背景を濃淡にし、選択状態は細い内側の破線で示す
  heat?: number;
  // 範囲選択中に状態が変わる予定（change）・削除される予定（remove）
  preview?: "change" | "remove";
  pressed?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
};

const STEP = 30; // 選択単位（分）
const SLOTS = (24 * 60) / STEP;
const TIME_W = 44; // 時刻目盛りの幅(px)
const INITIAL_HOUR = 8;
const CHUNK = 28; // 右端に近づいたときに追加する日数
const RENDER_MARGIN = 7; // 表示範囲の前後で枠を描画する日数
const DAY_MS = 86400_000;
const HEAD_H = 34; // 日付見出しの高さ(px)
const LONG_PRESS_MS = 450; // タッチ操作で範囲選択を始めるまでの長押し時間
const MOVE_TOL = 8; // 長押しの判定中に許す指の移動(px)。超えたらスクロールとして扱う
const EDGE = 28; // 範囲選択中に自動スクロールする表示領域の端の幅(px)

// ドラッグで選んだ範囲。originKey はドラッグを始めた候補（枠から始めた場合は null）
export type CalRange = DayRange & { originKey: string | null };

// 判定前は null（サーバー描画と初回描画で一致させ、判定後に配置を決める）
function useMedia(query: string): boolean | null {
  const [match, setMatch] = useState<boolean | null>(null);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const f = () => setMatch(mq.matches);
    f();
    mq.addEventListener("change", f);
    return () => mq.removeEventListener("change", f);
  }, [query]);
  return match;
}

function dayDiff(a: CivilDate, b: CivilDate): number {
  return Math.round((Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d)) / DAY_MS);
}

type ItemView = Omit<CalItem, "onClick"> & { clickable: boolean };

type DayProps = {
  index: number;
  day: CivilDate;
  tz: string;
  width: number;
  row: number;
  step: number;
  slots: number;
  isToday: boolean;
  active: boolean;
  interactive: boolean;
  nowMinute: number;
  tabSlot: number; // この列でTabキーの到達先になる枠（なければ -1）
  items: ItemView[];
  itemsSig: string;
  busy: [number, number][];
  busySig: string;
  sel: [number, number] | null; // 範囲選択中の枠（開始・終了。終了は含む）
  onCell: (start: Date) => void;
  onItem: (key: string) => void;
  onCellFocus: (day: number, slot: number) => void;
};

const DayColumn = memo(
  function DayColumn(p: DayProps) {
    const dayStart = zonedToUtc(p.day, 0, 0, p.tz).getTime();
    const dayEnd = zonedToUtc(addDays(p.day, 1), 0, 0, p.tz).getTime();
    const px = (t: number) => ((Math.min(Math.max(t, dayStart), dayEnd) - dayStart) / 60000 / p.step) * p.row;
    // 確認リンクは予定時間の長さから独立した高さで「予定あり」の直下に置く
    const coarse = p.row >= 44;
    const linkH = coarse ? 48 : 44;
    const dayH = p.slots * p.row;
    const busyBoxes = p.busy.map(([s, e]) => {
      const top = px(s);
      const height = Math.max(px(e) - top, 4);
      const linkTop = Math.max(0, Math.min(top + Math.min(height, 20), dayH - linkH));
      return { top, height, linkTop };
    });
    const dayUrl = busyBoxes.length > 0 ? googleCalendarDayUrl(p.day) : "";
    const dayLabel = `Googleカレンダーで詳細を確認（${formatDay(p.day)}）`;
    return (
      <div className={`cal-col${weekdayOf(p.day) === 1 ? " cal-week-start" : ""}`} style={{ width: p.width }}>
        <div className={`cal-head${p.isToday ? " cal-today" : ""}`}>
          {formatDay(p.day)}
          {p.isToday && <span className="visually-hidden">（今日）</span>}
        </div>
        <div className="cal-day" style={{ height: dayH }}>
          {p.active &&
            Array.from({ length: p.slots }, (_, i) => {
              const start = zonedToUtc(p.day, Math.floor((i * p.step) / 60), (i * p.step) % 60, p.tz);
              const cls = `cal-cell${i % 2 === 1 ? " cal-half" : ""}`;
              if (!p.interactive) return <div key={i} className={cls} style={{ height: p.row }} />;
              const past = p.step === 1440 ? dayEnd <= p.nowMinute : start.getTime() < p.nowMinute;
              return (
                <button
                  key={i}
                  type="button"
                  className={`${cls}${past ? " cal-past" : ""}`}
                  style={{ height: p.row }}
                  tabIndex={i === p.tabSlot ? 0 : -1}
                  aria-disabled={past || undefined}
                  data-cell={`${p.index}-${i}`}
                  data-past={past || undefined}
                  onFocus={() => p.onCellFocus(p.index, i)}
                  onClick={() => !past && p.onCell(start)}
                  aria-label={`${formatDay(p.day)} ${formatTime(start, p.tz)}${past ? "（選択不可）" : ""}`}
                />
              );
            })}
          {busyBoxes.map((b, i) => (
            <div key={`b${i}`} className="cal-busy" style={{ top: b.top, height: b.height }}>
              {b.height >= 18 && <span>予定あり</span>}
            </div>
          ))}
          {/* 枠やボタンの中に入れず兄弟要素として置く。参照元は送らない */}
          {busyBoxes.map((b, i) => (
            <a
              key={`l${i}`}
              className="cal-busy-link"
              href={dayUrl}
              target="_blank"
              rel="noopener noreferrer"
              referrerPolicy="no-referrer"
              style={{ top: b.linkTop, minHeight: linkH }}
              aria-label={dayLabel}
              title={dayLabel}
            >
              Googleカレンダーで詳細を確認
            </a>
          ))}
          {p.items.map((it) => {
            const top = px(it.start.getTime());
            const height = Math.max(px(it.end.getTime()) - top, p.row);
            const style = { top, height };
            const cls =
              `cal-item cal-${it.tone}` +
              (it.heat !== undefined ? ` cal-heat cal-heat-${it.heat}` : "") +
              (it.preview ? ` cal-preview-${it.preview}` : "");
            const body = (
              <>
                <span className="cal-item-text">
                  {it.text}
                </span>
                {it.best && <span className="cal-best-mark" aria-hidden>★</span>}
                {it.sub && <span className="cal-item-sub">{it.sub}</span>}
              </>
            );
            return it.clickable ? (
              <button
                key={it.key}
                type="button"
                className={cls}
                style={style}
                data-item={it.key}
                onClick={() => p.onItem(it.key)}
                aria-label={it.ariaLabel}
                aria-pressed={it.pressed}
              >
                {body}
              </button>
            ) : (
              <div key={it.key} className={cls} style={style}>
                {body}
              </div>
            );
          })}
          {p.sel && (
            <div className="cal-range" style={{ top: p.sel[0] * p.row, height: (p.sel[1] - p.sel[0] + 1) * p.row }} aria-hidden />
          )}
        </div>
      </div>
    );
  },
  (a, b) =>
    a.index === b.index &&
    a.width === b.width &&
    a.row === b.row &&
    a.step === b.step &&
    a.slots === b.slots &&
    a.isToday === b.isToday &&
    a.active === b.active &&
    a.interactive === b.interactive &&
    a.nowMinute === b.nowMinute &&
    a.tabSlot === b.tabSlot &&
    a.itemsSig === b.itemsSig &&
    a.busySig === b.busySig &&
    a.sel?.[0] === b.sel?.[0] &&
    a.sel?.[1] === b.sel?.[1] &&
    a.tz === b.tz,
);

// 縦は時刻、横は日付が連続するカレンダー。作成・投票・管理画面で共用する
export function WeekCalendar(props: {
  tz: string;
  initialDate?: Date;
  items: CalItem[];
  busy?: Busy[];
  onCellClick?: (start: Date) => void;
  onRangeChange?: (min: Date, max: Date) => void;
  itemCountLabel?: string;
  allDay?: boolean;
  // ドラッグによる範囲選択。onCellClick があれば枠・候補から、なければ候補からのみ始める
  onRangePreview?: (r: CalRange | null) => void;
  onRangeCommit?: (r: CalRange) => void;
}) {
  const { tz, items, busy = [], onCellClick, onRangeChange, itemCountLabel, onRangePreview, onRangeCommit, allDay = false } = props;
  const narrow = useMedia("(max-width: 640px)");
  const coarse = useMedia("(pointer: coarse)");
  const ready = narrow !== null && coarse !== null;
  const visible = narrow ? 3 : 7;
  // 横スクロール・移動の単位。広い画面は週（月曜始まり）、狭い画面は1日
  const snapDays = narrow ? 1 : 7;
  const step = allDay ? 1440 : STEP;
  const slots = allDay ? 1 : SLOTS;
  const row = allDay ? 64 : coarse ? 44 : 24;

  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  const nowMinute = Math.floor(now / 60_000) * 60_000;
  const today = civilOf(new Date(now), tz);
  const todayKey = civilKey(today);

  // 描画する日付の範囲。開始日は固定し、右端に近づいたら日数を追加する
  const [start] = useState<CivilDate>(() => {
    const cands = [civilOf(new Date(), tz), civilOf(props.initialDate ?? new Date(), tz), ...items.map((i) => civilOf(i.start, tz))];
    const earliest = cands.reduce((a, b) => (dayDiff(a, b) < 0 ? b : a));
    return startOfWeek(earliest);
  });
  const [count, setCount] = useState(() => {
    const cands = [civilOf(new Date(), tz), civilOf(props.initialDate ?? new Date(), tz), ...items.map((i) => civilOf(i.end, tz))];
    const latest = Math.max(...cands.map((c) => dayDiff(start, c)));
    return Math.max(latest + 15, 56);
  });
  const days = useMemo(() => Array.from({ length: count }, (_, i) => addDays(start, i)), [start, count]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [dayWidth, setDayWidth] = useState(0);
  const [first, setFirst] = useState(0);
  const firstRef = useRef(0);
  const pendingIndex = useRef<number | null>(null);
  const lastScrollAt = useRef(0);

  // 表示幅から1日の幅を決める（画面回転・ウィンドウサイズ変更に追従）
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !ready) return;
    const measure = () => setDayWidth(Math.max(40, (el.clientWidth - TIME_W) / visible));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [visible, ready]);

  // 初回: 初期表示日（広い画面では週の月曜）と8:00へ移動
  const initialized = useRef(false);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !dayWidth || initialized.current) return;
    initialized.current = true;
    const init = civilOf(props.initialDate ?? new Date(), tz);
    const idx = dayDiff(start, narrow ? init : startOfWeek(init));
    el.scrollLeft = idx * dayWidth;
    el.scrollTop = allDay ? 0 : INITIAL_HOUR * (60 / STEP) * row;
    // 現在の枠の高さで位置を決めたので、高さ変更による補正の基準も合わせる
    prevRow.current = row;
    firstRef.current = idx;
    setFirst(idx);
  }, [dayWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  // 幅・枠の高さが変わったら、先頭の日付と表示中の時刻を維持する
  const prevRow = useRef(row);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !initialized.current) return;
    firstRef.current = alignIndex(firstRef.current, snapDays);
    el.scrollLeft = firstRef.current * dayWidth;
    if (prevRow.current !== row) {
      el.scrollTop = (el.scrollTop * row) / prevRow.current;
      prevRow.current = row;
    }
  }, [dayWidth, row, snapDays]);

  // 日数を追加した後に、予約していた位置へ移動する
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || pendingIndex.current === null) return;
    el.scrollLeft = pendingIndex.current * dayWidth;
    pendingIndex.current = null;
  }, [count, dayWidth]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !dayWidth) return;
    lastScrollAt.current = Date.now();
    const idx = Math.max(0, Math.round(el.scrollLeft / dayWidth));
    if (idx !== firstRef.current) {
      firstRef.current = idx;
      setFirst(idx);
    }
    if (idx + visible > count - 14) setCount((c) => c + CHUNK);
  }, [dayWidth, visible, count]);

  function goTo(idx: number) {
    const el = scrollRef.current;
    if (!el) return;
    const target = alignIndex(idx, snapDays);
    if (target + visible > count) {
      pendingIndex.current = target;
      setCount(target + visible + CHUNK);
      return;
    }
    el.scrollLeft = target * dayWidth;
  }

  // 広い画面のトラックパッド・ホイールの横スクロールは、1回の操作（慣性を含む）で1週ずつ移動する
  // CSSのスナップだけでは、小さな操作で元の週に戻り、大きな操作で数週進むため
  const goToRef = useRef(goTo);
  goToRef.current = goTo;
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || narrow !== false) return;
    let acc = 0;
    let locked = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onWheel = (e: WheelEvent) => {
      // 縦方向が主の操作（通常のホイール・縦スクロール）はそのまま。Shift+ホイールは横として扱う
      const dx = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
      if (Math.abs(dx) <= Math.abs(e.shiftKey ? 0 : e.deltaY)) return;
      e.preventDefault();
      if (gesture.current?.active) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        acc = 0;
        locked = false;
      }, 200);
      if (locked) return;
      acc += dx;
      if (Math.abs(acc) < 30) return;
      locked = true;
      goToRef.current(firstRef.current + (acc > 0 ? 7 : -7));
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", onWheel);
      if (timer) clearTimeout(timer);
    };
  }, [narrow]);

  const firstDay = days[Math.min(first, days.length - 1)];
  const lastDay = addDays(firstDay, visible - 1);
  const rangeMin = zonedToUtc(firstDay, 0, 0, tz);
  const rangeMax = zonedToUtc(addDays(lastDay, 1), 0, 0, tz);

  // 表示期間の変更を、スクロールが止まってから通知する
  useEffect(() => {
    if (!onRangeChange || !dayWidth) return;
    const t = setTimeout(() => onRangeChange(rangeMin, rangeMax), 250);
    return () => clearTimeout(t);
  }, [rangeMin.getTime(), rangeMax.getTime(), dayWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  // スクロール中・スワイプ後のタップを選択として扱わない（キーボード操作は対象外）
  const down = useRef<{ x: number; y: number; blocked: boolean } | null>(null);
  const onPointerDownCapture = (e: React.PointerEvent) => {
    down.current = { x: e.clientX, y: e.clientY, blocked: Date.now() - lastScrollAt.current < 100 };
    startGesture(e);
  };

  // 範囲選択（ドラッグ）。マウスは押したまま別の枠へ移ったとき、タッチは長押しの後に始める
  // 通常のスワイプはスクロールのまま。範囲選択の開始後だけ、その指によるスクロールを止める
  const rangeMode = onRangeCommit ? (onCellClick ? "cells" : "items") : null;
  const previewRef = useRef(onRangePreview);
  previewRef.current = onRangePreview;
  const commitRef = useRef(onRangeCommit);
  commitRef.current = onRangeCommit;
  const [dragRect, setDragRect] = useState<CellRect | null>(null);
  const suppressClickUntil = useRef(0);
  type Gesture = {
    id: number;
    touch: boolean;
    x0: number;
    y0: number;
    x: number;
    y: number;
    start: CellPos;
    cur: CellPos;
    originKey: string | null;
    active: boolean;
    timer: number | null;
    raf: number | null;
    lastH: number;
    cleanup: () => void;
  };
  const gesture = useRef<Gesture | null>(null);
  const geo = useRef({ dayWidth, row, count, start, tz, nowMinute, step, slots, allDay, snapDays });
  geo.current = { dayWidth, row, count, start, tz, nowMinute, step, slots, allDay, snapDays };

  // 表示領域内の座標から枠を求める（候補・予定の上でも同じ）
  const cellAt = (x: number, y: number): CellPos => {
    const el = scrollRef.current!;
    const b = el.getBoundingClientRect();
    const { dayWidth: dw, row: rh, count: n } = geo.current;
    const d = Math.floor((x - b.left - TIME_W + el.scrollLeft) / dw);
    const s = Math.floor((y - b.top - HEAD_H + el.scrollTop) / rh);
    return { d: Math.min(Math.max(d, 0), n - 1), s: Math.min(Math.max(s, 0), geo.current.slots - 1) };
  };
  const rangeOf = (g: Gesture): CalRange => {
    const rect = normalizeRect(g.start, g.cur);
    return {
      ...(geo.current.allDay
        ? { fromDay: addDays(geo.current.start, rect.d0), toDay: addDays(geo.current.start, rect.d1), fromMin: 0, toMin: 1440 }
        : rectToRange(rect, geo.current.start)),
      originKey: g.originKey,
    };
  };
  const endGesture = (g: Gesture) => {
    g.cleanup();
    if (g.timer !== null) clearTimeout(g.timer);
    if (g.raf !== null) cancelAnimationFrame(g.raf);
    if (gesture.current === g) gesture.current = null;
    if (g.active) {
      setDragRect(null);
      previewRef.current?.(null);
    }
  };
  const track = (g: Gesture) => {
    const c = cellAt(g.x, g.y);
    if (c.d === g.cur.d && c.s === g.cur.s) return;
    g.cur = c;
    setDragRect(normalizeRect(g.start, c));
    previewRef.current?.(rangeOf(g));
  };
  // 表示領域の端に近づいたら縦は連続して、横は1日ずつ自動スクロールする
  const autoScroll = (g: Gesture) => {
    const el = scrollRef.current;
    if (!el || gesture.current !== g || !g.active) return;
    const b = el.getBoundingClientRect();
    if (g.y < b.top + HEAD_H + EDGE) el.scrollTop -= 8;
    else if (g.y > b.bottom - EDGE) el.scrollTop += 8;
    const t = performance.now();
    // 週単位の移動は間隔を長くし、行き過ぎを防ぐ
    if (t - g.lastH > (geo.current.snapDays > 1 ? 700 : 350)) {
      if (g.x < b.left + TIME_W + EDGE && el.scrollLeft > 0) {
        el.scrollLeft -= geo.current.dayWidth * geo.current.snapDays;
        g.lastH = t;
      } else if (g.x > b.right - EDGE) {
        el.scrollLeft += geo.current.dayWidth * geo.current.snapDays;
        g.lastH = t;
      }
    }
    track(g);
    g.raf = requestAnimationFrame(() => autoScroll(g));
  };
  const activate = (g: Gesture) => {
    if (gesture.current !== g) return;
    g.timer = null;
    g.active = true;
    g.cur = cellAt(g.x, g.y);
    g.lastH = performance.now();
    setDragRect(normalizeRect(g.start, g.cur));
    previewRef.current?.(rangeOf(g));
    g.raf = requestAnimationFrame(() => autoScroll(g));
  };
  // 動かさずに離した場合は通常のクリック・タップと同じ操作にする
  const tap = (g: Gesture) => {
    if (g.originKey) return onItem(g.originKey);
    const { start: first0, tz: z, nowMinute: nm } = geo.current;
    const min = g.start.s * geo.current.step;
    const t = zonedToUtc(addDays(first0, g.start.d), Math.floor(min / 60), min % 60, z);
    if (t.getTime() >= nm) onCell(t);
  };
  function startGesture(e: React.PointerEvent) {
    if (!rangeMode || !e.isPrimary || e.button !== 0 || gesture.current || !dayWidth) return;
    const t = e.target as HTMLElement;
    if (t.closest("a")) return;
    const itemEl = t.closest<HTMLElement>("[data-item]");
    if (!itemEl && !(rangeMode === "cells" && t.closest("[data-cell]"))) return;
    const g: Gesture = {
      id: e.pointerId,
      touch: e.pointerType !== "mouse",
      x0: e.clientX,
      y0: e.clientY,
      x: e.clientX,
      y: e.clientY,
      start: cellAt(e.clientX, e.clientY),
      cur: cellAt(e.clientX, e.clientY),
      originKey: itemEl?.dataset.item ?? null,
      active: false,
      timer: null,
      raf: null,
      lastH: 0,
      cleanup: () => undefined,
    };
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== g.id) return;
      g.x = ev.clientX;
      g.y = ev.clientY;
      if (g.active) return track(g);
      if (g.touch) {
        // 長押しの前に動いたらスクロールとして扱う
        if (Math.hypot(g.x - g.x0, g.y - g.y0) > MOVE_TOL) endGesture(g);
        return;
      }
      const c = cellAt(g.x, g.y);
      if (c.d !== g.start.d || c.s !== g.start.s) activate(g);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== g.id) return;
      if (!g.active) return endGesture(g);
      const same = g.cur.d === g.start.d && g.cur.s === g.start.s;
      const range = rangeOf(g);
      endGesture(g);
      suppressClickUntil.current = Date.now() + 600;
      if (same) tap(g);
      else commitRef.current?.(range);
    };
    // 中断（OSによる取り消し・Escキー）では未確定の変更を破棄する
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId === g.id) endGesture(g);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || !g.active) return;
      suppressClickUntil.current = Date.now() + 600;
      endGesture(g);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key);
    g.cleanup = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
    };
    if (g.touch) g.timer = window.setTimeout(() => activate(g), LONG_PRESS_MS);
    gesture.current = g;
  }
  // 範囲選択の開始後は、その指の動きでスクロールしない（passive: false で登録する）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const h = (ev: TouchEvent) => {
      if (gesture.current?.active) ev.preventDefault();
    };
    el.addEventListener("touchmove", h, { passive: false });
    return () => {
      el.removeEventListener("touchmove", h);
      const g = gesture.current;
      if (g) endGesture(g);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const onClickCapture = (e: React.MouseEvent) => {
    // 範囲選択の終了直後のクリックは選択として扱わない（結果が反転しないように）
    if (e.detail !== 0 && Date.now() < suppressClickUntil.current) {
      suppressClickUntil.current = 0;
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if (e.detail === 0 || !down.current) return;
    const d = down.current;
    if (d.blocked || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  // キーボード: 矢印キーで枠を移動（Tabキーの到達先は1枠のみ）
  const [focusCell, setFocusCell] = useState<{ d: number; s: number } | null>(null);
  const onCellFocus = useCallback((d: number, s: number) => setFocusCell({ d, s }), []);
  const onKeyDown = (e: React.KeyboardEvent) => {
    const t = e.target as HTMLElement;
    const m = t.dataset.cell?.match(/^(\d+)-(\d+)$/);
    if (!m) return;
    let d = Number(m[1]);
    let s = Number(m[2]);
    if (e.key === "ArrowUp") s = Math.max(0, s - 1);
    else if (e.key === "ArrowDown") s = Math.min(slots - 1, s + 1);
    else if (e.key === "ArrowLeft") d = Math.max(0, d - 1);
    else if (e.key === "ArrowRight") d = d + 1;
    else return;
    e.preventDefault();
    if (d + visible > count) setCount((c) => c + CHUNK);
    setFocusCell({ d, s });
    // 移動先の枠が表示範囲に収まるようにスクロールしてからフォーカスする
    const el = scrollRef.current;
    if (el) {
      // 広い画面は移動先を含む週、狭い画面は移動先が端に来る位置へ
      if (d < firstRef.current) goTo(d);
      else if (d >= firstRef.current + visible) goTo(narrow ? d - visible + 1 : d);
      const top = s * row;
      const viewH = el.clientHeight - 34;
      if (top < el.scrollTop) el.scrollTop = top;
      else if (top + row > el.scrollTop + viewH) el.scrollTop = top + row - viewH;
    }
    // 描画済みならすぐに、未描画（日数の追加直後など）なら次のフレームでフォーカスする
    const find = () => scrollRef.current?.querySelector<HTMLElement>(`[data-cell="${d}-${s}"]`);
    const target = find();
    if (target) target.focus({ preventScroll: true });
    else requestAnimationFrame(() => find()?.focus({ preventScroll: true }));
  };

  const activeFrom = first - RENDER_MARGIN;
  const activeTo = first + visible + RENDER_MARGIN;
  // Tabキーの到達先: 最後にフォーカスした枠、なければ表示中の今日以降の最初の日の 8:00（今日なら現在以降）
  const todayIndex = dayDiff(start, today);
  const defaultDay = Math.min(Math.max(first, todayIndex), first + visible - 1);
  const nowSlot = allDay ? 0 : Math.ceil((Date.now() - zonedToUtc(today, 0, 0, tz).getTime()) / 60000 / STEP);
  const defaultSlot =
    allDay ? 0 : defaultDay === todayIndex ? Math.min(SLOTS - 1, Math.max(INITIAL_HOUR * (60 / STEP), nowSlot)) : INITIAL_HOUR * (60 / STEP);
  const focusActive = focusCell && focusCell.d >= activeFrom && focusCell.d < activeTo;
  const tabDay = focusActive ? focusCell.d : defaultDay;
  const tabSlot = focusActive ? focusCell.s : defaultSlot;

  // 候補・予定を日ごとに振り分ける（描画対象の日のみ）
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const cellRef = useRef(onCellClick);
  cellRef.current = onCellClick;
  const onCell = useCallback((s: Date) => cellRef.current?.(s), []);
  const onItem = useCallback((key: string) => itemsRef.current.find((i) => i.key === key)?.onClick?.(), []);
  const busyMs = useMemo(
    () => busy.map((b) => [new Date(b.start).getTime(), new Date(b.end).getTime()] as [number, number]),
    [busy],
  );

  const inView = items.filter((it) => it.start < rangeMax && it.end > rangeMin).length;
  // 年月表示から開く日付選択。年の選択肢は今年の翌年と、候補の最も遅い年まで
  const [pickerOpen, setPickerOpen] = useState(false);
  const pickerId = useId();
  const monthRef = useRef<HTMLButtonElement>(null);
  const closePicker = useCallback((restoreFocus: boolean) => {
    setPickerOpen(false);
    if (restoreFocus) monthRef.current?.focus();
  }, []);
  const maxYear = Math.max(today.y + 1, ...items.map((i) => civilOf(i.end, tz).y));
  const monthLabel =
    firstDay.y === lastDay.y && firstDay.m === lastDay.m
      ? `${firstDay.y}年${firstDay.m}月`
      : firstDay.y === lastDay.y
        ? `${firstDay.y}年${firstDay.m}–${lastDay.m}月`
        : `${firstDay.y}年${firstDay.m}月–${lastDay.y}年${lastDay.m}月`;

  return (
    <div className={`cal${allDay ? " cal-all-day" : ""}${narrow ? "" : " cal-wide"}${dragRect ? " cal-dragging" : ""}`}>
      <div className="cal-nav">
        <button type="button" className="secondary" onClick={() => goTo(dayDiff(start, today))}>
          今日
        </button>
        <button
          type="button"
          ref={monthRef}
          className="cal-month"
          aria-expanded={pickerOpen}
          aria-controls={pickerOpen ? pickerId : undefined}
          aria-haspopup="dialog"
          onClick={() => setPickerOpen((o) => !o)}
        >
          <span aria-live="polite">{monthLabel}</span>
          <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden focusable={false}>
            <path d="M3 4.5l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
        {pickerOpen && (
          <MonthPicker
            id={pickerId}
            min={start}
            maxYear={maxYear}
            today={today}
            viewFrom={firstDay}
            viewTo={lastDay}
            toggleRef={monthRef}
            onClose={closePicker}
            onPick={(d) => {
              goTo(dayDiff(start, d));
              closePicker(true);
            }}
          />
        )}
        {itemCountLabel && items.length > 0 && (
          <span className="cal-count" aria-label={`この期間の${itemCountLabel} ${inView}件（全${items.length}件）`}>
            {itemCountLabel} {inView}/{items.length}件
          </span>
        )}
      </div>
      <div
        className="cal-scroll"
        ref={scrollRef}
        onScroll={onScroll}
        onPointerDownCapture={onPointerDownCapture}
        onClickCapture={onClickCapture}
        onContextMenu={(e) => gesture.current && e.preventDefault()}
        onKeyDown={onKeyDown}
        style={{ scrollPaddingLeft: TIME_W }}
      >
        <div className="cal-inner" style={{ width: TIME_W + count * dayWidth }}>
          <div className="cal-timecol" style={{ width: TIME_W }}>
            <div className="cal-corner" />
            <div className="cal-times" style={{ height: slots * row }}>
              {!allDay && Array.from({ length: 24 }, (_, h) => (
                <div key={h} className="cal-time" style={{ top: h * 2 * row }}>
                  {h > 0 ? `${h}:00` : ""}
                </div>
              ))}
            </div>
          </div>
          {dayWidth > 0 &&
            days.map((d, i) => {
              const active = i >= activeFrom && i < activeTo;
              const key = civilKey(d);
              let dayItems: ItemView[] = [];
              let dayBusy: [number, number][] = [];
              if (active) {
                const ds = zonedToUtc(d, 0, 0, tz).getTime();
                const de = zonedToUtc(addDays(d, 1), 0, 0, tz).getTime();
                dayItems = items
                  .filter((it) => it.start.getTime() < de && it.end.getTime() > ds)
                  .map(({ onClick, ...rest }) => ({ ...rest, clickable: Boolean(onClick) }));
                dayBusy = busyMs.filter(([s, e]) => s < de && e > ds);
              }
              return (
                <DayColumn
                  key={key}
                  index={i}
                  day={d}
                  tz={tz}
                  width={dayWidth}
                  row={row}
                  step={step}
                  slots={slots}
                  isToday={key === todayKey}
                  active={active}
                  interactive={Boolean(onCellClick)}
                  nowMinute={nowMinute}
                  tabSlot={i === tabDay ? tabSlot : -1}
                  items={dayItems}
                  itemsSig={dayItems
                    .map((it) => `${it.key}|${it.clickable}|${it.tone}|${it.best}|${it.heat}|${it.preview}|${it.text}|${it.sub}|${it.pressed}|${it.ariaLabel}|${it.start.getTime()}|${it.end.getTime()}`)
                    .join(";")}
                  busy={dayBusy}
                  busySig={dayBusy.map(([s, e]) => `${s}-${e}`).join(";")}
                  sel={dragRect && i >= dragRect.d0 && i <= dragRect.d1 ? [dragRect.s0, dragRect.s1] : null}
                  onCell={onCell}
                  onItem={onItem}
                  onCellFocus={onCellFocus}
                />
              );
            })}
        </div>
      </div>
    </div>
  );
}

"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  addDays,
  civilKey,
  civilOf,
  formatDay,
  formatTime,
  overlaps,
  zonedToUtc,
  type CivilDate,
} from "@/lib/time.ts";
import type { Busy } from "@/lib/types.ts";
import { normalizeRect, rectToRange, type CellPos, type CellRect, type DayRange } from "@/lib/range-select.ts";
import { alignIndex, offscreenCandidates, guardCalendarClick, startOfWeek } from "@/lib/calendar-nav.ts";
import { MonthPicker } from "./MonthPicker.tsx";

export type CalItem = {
  key: string;
  start: Date;
  end: Date;
  text: string;
  sub?: string;
  // ghost: 範囲選択中に追加される予定の候補
  tone: "selected" | "candidate" | "ghost";
  // 参加人数が最多の候補。人数を強調する
  best?: boolean;
  // 参加人数の濃淡（0〜4）。指定すると背景を濃淡にし、選択状態は細い内側の破線で示す
  heat?: number;
  // 範囲選択中に状態が変わる予定（change）・削除される予定（remove）
  preview?: "change" | "remove";
  pressed?: boolean;
  onClick?: () => void;
  ariaLabel?: string;
};

// 点の予定は開始位置に短く表示する。操作領域は1行分のままにする。
function itemHeight(item: Pick<CalItem, "start" | "end">, pixels: number, row: number) {
  return item.start.getTime() === item.end.getTime() ? Math.max(16, row / 2) : Math.max(row, pixels);
}

const STEP = 30; // 選択単位（分）
const SLOTS = (24 * 60) / STEP;
const SHOW_MONTH_PICKER = false;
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
  excluded: boolean;
  busySig: string;
  sel: [number, number] | null; // 範囲選択中の枠（開始・終了。終了は含む）
  onCell: (start: Date, past: boolean) => void;
  onItem: (key: string) => void;
  onCellFocus: (day: number, slot: number) => void;
};

const DayColumn = memo(
  function DayColumn(p: DayProps) {
    const dayStart = zonedToUtc(p.day, 0, 0, p.tz).getTime();
    const dayEnd = zonedToUtc(addDays(p.day, 1), 0, 0, p.tz).getTime();
    const px = (t: number) => ((Math.min(Math.max(t, dayStart), dayEnd) - dayStart) / 60000 / p.step) * p.row;
    // 終日の1枠表示では、その日に重なる予定をまとめて日付全体に描画する。
    const busyBoxes = p.excluded
      ? [{ top: 0, height: p.slots * p.row }]
      : p.slots === 1 && p.busy.length > 0
      ? [{ top: 0, height: p.row }]
      : p.busy.map(([s, e]) => {
          const top = px(s);
          const height = Math.max(px(e) - top, 4);
          return { top, height };
        });
    const ends = new Set(p.items.filter((it) => it.end > it.start).map((it) => it.end.getTime()));
    return (
      <div className="cal-col" style={{ width: p.width }}>
        <div className={`cal-head${p.isToday ? " cal-today" : ""}`}>
          {formatDay(p.day)}
          {p.isToday && <span className="visually-hidden">（今日）</span>}
        </div>
        <div className="cal-day" style={{ height: p.slots * p.row }}>
          {p.active &&
            Array.from({ length: p.slots }, (_, i) => {
              const start = zonedToUtc(p.day, Math.floor((i * p.step) / 60), (i * p.step) % 60, p.tz);
              const inRange = p.sel && i >= p.sel[0] && i <= p.sel[1];
              const cls = `cal-cell${i % 2 === 1 ? " cal-half" : ""}${inRange ? " cal-in-range" : ""}`;
              if (!p.interactive) return <div key={i} className={cls} style={{ height: p.row }} />;
              const past = p.step === 1440 ? dayEnd <= p.nowMinute : start.getTime() < p.nowMinute;
              return (
                <button
                  key={i}
                  type="button"
                  className={`${cls}${past ? " cal-past" : ""}`}
                  style={{ height: p.row }}
                  tabIndex={i === p.tabSlot ? 0 : -1}
                  aria-disabled={past || p.excluded || undefined}
                  data-cell={`${p.index}-${i}`}
                  data-past={past || undefined}
                  onFocus={() => p.onCellFocus(p.index, i)}
                  onClick={() => p.onCell(start, past)}
                  aria-label={`${formatDay(p.day)} ${formatTime(start, p.tz)}${past || p.excluded ? "（選択不可）" : ""}`}
                />
              );
            })}
          {busyBoxes.map((b, i) => (
            <div key={`b${i}`} className="cal-busy" style={{ top: b.top, height: b.height }} role="img" aria-label={p.excluded ? "除外日" : "Googleカレンダーの予定"} />
          ))}
          {p.items.map((it) => {
            const top = px(it.start.getTime());
            const height = itemHeight(it, px(it.end.getTime()) - top, p.row);
            const style = { top, height, "--row-height": `${p.row}px` };
            const cls =
              `cal-item cal-${it.tone}` +
              (it.best ? " cal-best" : "") +
              (height < p.row ? " cal-point" : "") +
              (ends.has(it.start.getTime()) ? " cal-adjacent" : "") +
              (it.heat !== undefined ? ` cal-heat cal-heat-${it.heat}` : "") +
              (it.preview ? ` cal-preview-${it.preview}` : "");
            const body = (
              <>
                <span className="cal-item-text">
                  {it.text}
                </span>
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
    a.excluded === b.excluded &&
    a.busySig === b.busySig &&
    a.sel?.[0] === b.sel?.[0] &&
    a.sel?.[1] === b.sel?.[1] &&
    a.tz === b.tz,
);

// スクロール中の再描画を案内ボタンに限定する。
function CandidateDirections({ scrollRef, boxes, jump }: {
  scrollRef: React.RefObject<HTMLDivElement | null>;
  boxes: { item: CalItem; day: number; left: number; right: number; top: number; bottom: number }[];
  jump: (day: number | null, detail: number) => void;
}) {
  const [view, setView] = useState<{ left: number; right: number; top: number; bottom: number } | null>(null);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => setView({
      left: el.scrollLeft,
      right: el.scrollLeft + el.clientWidth - TIME_W,
      top: el.scrollTop,
      bottom: el.scrollTop + el.clientHeight - HEAD_H,
    });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener("scroll", measure);
    return () => {
      observer.disconnect();
      el.removeEventListener("scroll", measure);
    };
  }, [scrollRef]);

  if (!view) return null;
  const groups = offscreenCandidates(boxes, view);
  const labels = { left: "左", right: "右", up: "上", down: "下" };
  const angles = { left: 180, right: 0, up: -90, down: 90 };
  return (
    <div className="cal-directions">
      {Array.from(groups, ([direction, { target, count }]) => (
        <button
          key={direction}
          type="button"
          className={`cal-direction cal-direction-${direction}`}
          aria-label={`${labels[direction]}に候補${count}件。最も近い候補に移動`}
          onClick={(event) => {
            const el = scrollRef.current;
            if (!el) return;
            jump(target.left < view.left - 1 || target.right > view.right + 1 ? target.day : null, event.detail);
            const height = el.clientHeight - HEAD_H;
            el.scrollTop = target.top - Math.max(0, (height - (target.bottom - target.top)) / 2);
            // 移動後に描画される候補へフォーカスする。選択状態は変更しない。
            requestAnimationFrame(() => {
              el.querySelector<HTMLElement>(`[data-item="${CSS.escape(target.item.key)}"]`)?.focus({ preventScroll: true });
            });
          }}
        >
          <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
            <path transform={`rotate(${angles[direction]} 8 8)`} d="M2 8h12M9 3l5 5-5 5" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {count}
        </button>
      ))}
    </div>
  );
}

// 縦は時刻、横は日付が連続するカレンダー。作成・日程調整ページで共用する
export function WeekCalendar(props: {
  toolbar?: React.ReactNode;
  tz: string;
  initialDate?: Date;
  items: CalItem[];
  isExcluded?: (day: CivilDate) => boolean;
  busy?: Busy[];
  onCellClick?: (start: Date, past: boolean) => void;
  onRangeChange?: (min: Date, max: Date) => void;
  allDay?: boolean;
  // ドラッグによる範囲選択。onCellClick があれば枠・候補から、なければ候補からのみ始める
  onRangePreview?: (r: CalRange | null) => void;
  onRangeCommit?: (r: CalRange) => void;
}) {
  const { tz, items, busy = [], onCellClick, onRangeChange, onRangePreview, onRangeCommit, allDay = false } = props;
  const narrow = useMedia("(max-width: 640px)");
  const coarse = useMedia("(pointer: coarse)");
  const ready = narrow !== null && coarse !== null;
  const visible = narrow ? 3 : 7;
  // 「今日」・日付選択・キーボードで移動するときの揃え方。広い画面は週（月曜始まり）、狭い画面は1日
  // 通常の横スクロールは揃えず、ブラウザ標準の連続スクロールのまま任意の位置で止まる
  const jumpDays = narrow ? 1 : 7;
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
  // 横位置（日数。小数を含む）。幅が変わったときに同じ位置を保つ
  const posRef = useRef(0);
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
    prevDayWidth.current = dayWidth;
    el.scrollTop = allDay ? 0 : INITIAL_HOUR * (60 / STEP) * row;
    // 現在の枠の高さで位置を決めたので、高さ変更による補正の基準も合わせる
    prevRow.current = row;
    firstRef.current = idx;
    posRef.current = idx;
    setFirst(idx);
  }, [dayWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  // 幅・枠の高さが変わったら、表示中の日付と時刻を維持する
  const prevRow = useRef(row);
  const prevDayWidth = useRef(dayWidth);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || !initialized.current) return;
    if (prevDayWidth.current !== dayWidth) {
      el.scrollLeft = posRef.current * dayWidth;
      prevDayWidth.current = dayWidth;
    }
    if (prevRow.current !== row) {
      el.scrollTop = (el.scrollTop * row) / prevRow.current;
      prevRow.current = row;
    }
  }, [dayWidth, row]);

  // 日数を追加した後に、予約していた位置へ移動する
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el || pendingIndex.current === null) return;
    el.scrollLeft = pendingIndex.current * dayWidth;
    pendingIndex.current = null;
  }, [count, dayWidth]);

  const todayIndex = dayDiff(start, today);
  const [todayDirection, setTodayDirection] = useState<"left" | "right" | null>(null);
  const updateTodayDirection = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !dayWidth) return;
    // 日付列が一部でも見えていれば隠す。固定の時刻列は表示幅に含めない。
    const left = Math.round(todayIndex * dayWidth - el.scrollLeft);
    const right = Math.round((todayIndex + 1) * dayWidth - el.scrollLeft);
    setTodayDirection(right <= 0 ? "left" : left >= el.clientWidth - TIME_W ? "right" : null);
  }, [todayIndex, dayWidth]);
  useLayoutEffect(updateTodayDirection, [updateTodayDirection]);

  const onScroll = useCallback(() => {
    const el = scrollRef.current;
    if (!el || !dayWidth) return;
    updateTodayDirection();
    lastScrollAt.current = Date.now();
    posRef.current = el.scrollLeft / dayWidth;
    const idx = Math.max(0, Math.round(posRef.current));
    if (idx !== firstRef.current) {
      firstRef.current = idx;
      setFirst(idx);
    }
    if (idx + visible > count - 14) setCount((c) => c + CHUNK);
  }, [dayWidth, visible, count, updateTodayDirection]);

  function goTo(idx: number) {
    const el = scrollRef.current;
    if (!el) return;
    const target = alignIndex(idx, jumpDays);
    if (target + visible > count) {
      pendingIndex.current = target;
      setCount(target + visible + CHUNK);
      return;
    }
    el.scrollLeft = target * dayWidth;
  }

  const firstDay = days[Math.min(first, days.length - 1)];
  const lastDay = addDays(firstDay, visible - 1);
  // 通知する表示期間。横スクロールは日の途中でも止まるため、両端で一部だけ見えている日を含める
  const notifyMin = zonedToUtc(addDays(firstDay, -1), 0, 0, tz);
  const notifyMax = zonedToUtc(addDays(lastDay, 2), 0, 0, tz);

  // 表示期間の変更を、スクロールが止まってから通知する
  useEffect(() => {
    if (!onRangeChange || !dayWidth) return;
    const t = setTimeout(() => onRangeChange(notifyMin, notifyMax), 250);
    return () => clearTimeout(t);
  }, [notifyMin.getTime(), notifyMax.getTime(), dayWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  // 日付選択の状態（押下・クリックの判定に使う）
  const pickerOpenRef = useRef(false);
  const afterPick = useRef(false);
  // スクロール中・スワイプ後のタップを選択として扱わない（キーボード操作は対象外）
  const down = useRef<{ x: number; y: number; blocked: boolean } | null>(null);
  const onPointerDownCapture = (e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest(".cal-corner")) return;
    // 日付選択を開いている間の押下は、日付選択を閉じる操作として扱い、候補の選択・範囲選択を始めない
    if (pickerOpenRef.current) {
      down.current = { x: e.clientX, y: e.clientY, blocked: true };
      return;
    }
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
    cleanup: () => void;
  };
  const gesture = useRef<Gesture | null>(null);
  const geo = useRef({ dayWidth, row, count, start, tz, nowMinute, step, slots, allDay });
  geo.current = { dayWidth, row, count, start, tz, nowMinute, step, slots, allDay };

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
  // 表示領域の端に近づいたら、縦・横とも連続して自動スクロールする（横は約0.3秒で1日分）
  const autoScroll = (g: Gesture) => {
    const el = scrollRef.current;
    if (!el || gesture.current !== g || !g.active) return;
    const b = el.getBoundingClientRect();
    if (g.y < b.top + HEAD_H + EDGE) el.scrollTop -= 8;
    else if (g.y > b.bottom - EDGE) el.scrollTop += 8;
    const dx = Math.max(4, geo.current.dayWidth / 20);
    if (g.x < b.left + TIME_W + EDGE) el.scrollLeft -= dx;
    else if (g.x > b.right - EDGE) el.scrollLeft += dx;
    track(g);
    g.raf = requestAnimationFrame(() => autoScroll(g));
  };
  const activate = (g: Gesture) => {
    if (gesture.current !== g) return;
    g.timer = null;
    g.active = true;
    g.cur = cellAt(g.x, g.y);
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
    onCell(t, geo.current.allDay ? zonedToUtc(addDays(first0, g.start.d + 1), 0, 0, z).getTime() <= nm : t.getTime() < nm);
  };
  function startGesture(e: React.PointerEvent) {
    if (!rangeMode || !e.isPrimary || e.button !== 0 || gesture.current || !dayWidth) return;
    const t = e.target as HTMLElement;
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
    if ((e.target as HTMLElement).closest(".cal-corner")) return;
    // 日付選択を開いている間と、日付を押した操作に続く連続クリックは、候補の操作として扱わない
    const guard = guardCalendarClick({ pickerOpen: pickerOpenRef.current, afterPick: afterPick.current }, e.detail);
    afterPick.current = guard.afterPick;
    if (guard.block) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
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
  const onCell = useCallback((s: Date, past: boolean) => cellRef.current?.(s, past), []);
  const onItem = useCallback((key: string) => itemsRef.current.find((i) => i.key === key)?.onClick?.(), []);
  const busyMs = useMemo(
    () => busy.map((b) => [new Date(b.start).getTime(), new Date(b.end).getTime()] as [number, number]),
    [busy],
  );

  // 描画範囲外の日も含め、DayColumn と同じ最小高さで判定する。
  const boxes = useMemo(() => items.filter((item) => item.tone !== "ghost").map((item) => {
    const date = civilOf(item.start, tz);
    const day = dayDiff(start, date);
    const midnight = zonedToUtc(date, 0, 0, tz).getTime();
    const top = allDay ? 0 : (item.start.getTime() - midnight) / 60000 / step * row;
    const bottom = allDay ? row : top + itemHeight(item, (item.end.getTime() - item.start.getTime()) / 60000 / step * row, row);
    return { item, day, left: day * dayWidth, right: (day + 1) * dayWidth, top, bottom };
  }), [items, start, tz, allDay, dayWidth, step, row]);

  // 年月表示から開く日付選択。年の選択肢は今年の翌年と、候補の最も遅い年まで
  const [pickerOpen, setPickerOpen] = useState(false);
  pickerOpenRef.current = pickerOpen;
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
    <div className={`cal${allDay ? " cal-all-day" : ""}${dragRect ? " cal-dragging" : ""}`}>
      {props.toolbar}
      {SHOW_MONTH_PICKER ? (
        <div className="cal-nav">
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
              onPick={(d, detail) => {
                // マウス・タッチで選んだ場合は、続く連続クリックを背後の枠の操作として扱わない
                afterPick.current = detail > 0;
                goTo(dayDiff(start, d));
                closePicker(true);
              }}
            />
          )}
        </div>
      ) : (
        <span className="visually-hidden" aria-live="polite">{monthLabel}</span>
      )}
      <div className="cal-window">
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
              <div className="cal-corner">
                {todayDirection && (
                  <button
                    type="button"
                    data-direction={todayDirection}
                    aria-label="今日に移動"
                    onClick={() => goTo(todayIndex)}
                  >
                    <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
                      <path d="M3 1.5 10 6 3 10.5Z" fill="currentColor" />
                    </svg>
                    今日
                  </button>
                )}
              </div>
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
                    .filter((it) => overlaps(it.start.getTime(), it.end.getTime(), ds, de))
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
                    excluded={active && Boolean(props.isExcluded?.(d))}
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
        {dayWidth > 0 && boxes.length > 0 && !dragRect && !pickerOpen && (
          <CandidateDirections scrollRef={scrollRef} boxes={boxes} jump={(day, detail) => {
            afterPick.current = detail > 0;
            if (day !== null) goTo(day);
          }} />
        )}
      </div>
    </div>
  );
}

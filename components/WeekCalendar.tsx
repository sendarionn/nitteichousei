"use client";

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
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

export type CalItem = {
  key: string;
  start: Date;
  end: Date;
  text: string;
  sub?: string;
  tone: "selected" | "candidate";
  // 参加人数が最多の候補。選択状態と重なっても枠と★で識別する
  best?: boolean;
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

// 月曜始まり
function startOfWeek(c: CivilDate): CivilDate {
  return addDays(c, -((weekdayOf(c) + 6) % 7));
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
  isToday: boolean;
  active: boolean;
  interactive: boolean;
  nowMinute: number;
  tabSlot: number; // この列でTabキーの到達先になる枠（なければ -1）
  items: ItemView[];
  itemsSig: string;
  busy: [number, number][];
  busySig: string;
  onCell: (start: Date) => void;
  onItem: (key: string) => void;
  onCellFocus: (day: number, slot: number) => void;
};

const DayColumn = memo(
  function DayColumn(p: DayProps) {
    const dayStart = zonedToUtc(p.day, 0, 0, p.tz).getTime();
    const dayEnd = zonedToUtc(addDays(p.day, 1), 0, 0, p.tz).getTime();
    const px = (t: number) => ((Math.min(Math.max(t, dayStart), dayEnd) - dayStart) / 60000 / STEP) * p.row;
    // 予定ありの右端に置く確認リンク。短い予定でも押せる高さを確保し、列の中に収める
    const coarse = p.row >= 44;
    const linkW = coarse ? 32 : 28;
    const linkH = coarse ? 44 : 24;
    const dayH = SLOTS * p.row;
    const busyBoxes = p.busy.map(([s, e]) => {
      const top = px(s);
      const height = Math.max(px(e) - top, 4);
      const lh = Math.max(height, linkH);
      return { top, height, linkTop: Math.max(0, Math.min(top, dayH - lh)), linkH: lh };
    });
    const dayUrl = busyBoxes.length > 0 ? googleCalendarDayUrl(p.day) : "";
    const dayLabel = `Googleカレンダーで確認（${formatDay(p.day)}）`;
    return (
      <div className="cal-col" style={{ width: p.width }}>
        <div className={`cal-head${p.isToday ? " cal-today" : ""}`}>
          {formatDay(p.day)}
          {p.isToday && <span className="visually-hidden">（今日）</span>}
        </div>
        <div className="cal-day" style={{ height: dayH }}>
          {p.active &&
            Array.from({ length: SLOTS }, (_, i) => {
              const start = zonedToUtc(p.day, Math.floor((i * STEP) / 60), (i * STEP) % 60, p.tz);
              const cls = `cal-cell${i % 2 === 1 ? " cal-half" : ""}`;
              if (!p.interactive) return <div key={i} className={cls} style={{ height: p.row }} />;
              const past = start.getTime() < p.nowMinute;
              return (
                <button
                  key={i}
                  type="button"
                  className={`${cls}${past ? " cal-past" : ""}`}
                  style={{ height: p.row }}
                  tabIndex={i === p.tabSlot ? 0 : -1}
                  aria-disabled={past || undefined}
                  data-cell={`${p.index}-${i}`}
                  onFocus={() => p.onCellFocus(p.index, i)}
                  onClick={() => !past && p.onCell(start)}
                  aria-label={`${formatDay(p.day)} ${formatTime(start, p.tz)}${past ? "（選択不可）" : ""}`}
                />
              );
            })}
          {busyBoxes.map((b, i) => (
            <div key={`b${i}`} className="cal-busy" style={{ top: b.top, height: b.height, paddingRight: linkW }}>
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
              style={{ top: b.linkTop, height: b.linkH, width: linkW }}
              aria-label={dayLabel}
              title={dayLabel}
            >
              確認
            </a>
          ))}
          {p.items.map((it) => {
            const top = px(it.start.getTime());
            const height = Math.max(px(it.end.getTime()) - top, p.row);
            // 確認リンクと重なる候補は右端を空けて、候補とリンクの両方を押せるようにする
            const underLink = busyBoxes.some((b) => top < b.linkTop + b.linkH && top + height > b.linkTop);
            const style = underLink ? { top, height, right: linkW + 3 } : { top, height };
            const cls = `cal-item cal-${it.tone}${it.best ? " cal-best" : ""}`;
            const body = (
              <>
                <span className="cal-item-text">
                  {it.best && "★ "}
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
        </div>
      </div>
    );
  },
  (a, b) =>
    a.index === b.index &&
    a.width === b.width &&
    a.row === b.row &&
    a.isToday === b.isToday &&
    a.active === b.active &&
    a.interactive === b.interactive &&
    a.nowMinute === b.nowMinute &&
    a.tabSlot === b.tabSlot &&
    a.itemsSig === b.itemsSig &&
    a.busySig === b.busySig &&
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
}) {
  const { tz, items, busy = [], onCellClick, onRangeChange, itemCountLabel } = props;
  const narrow = useMedia("(max-width: 640px)");
  const coarse = useMedia("(pointer: coarse)");
  const ready = narrow !== null && coarse !== null;
  const visible = narrow ? 3 : 7;
  const row = coarse ? 44 : 24; // 30分枠の高さ。タッチ操作では44px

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
    el.scrollTop = INITIAL_HOUR * (60 / STEP) * row;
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
    el.scrollLeft = firstRef.current * dayWidth;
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
    const target = Math.max(0, idx);
    if (target + visible > count) {
      pendingIndex.current = target;
      setCount(target + visible + CHUNK);
      return;
    }
    el.scrollLeft = target * dayWidth;
  }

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
  };
  const onClickCapture = (e: React.MouseEvent) => {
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
    else if (e.key === "ArrowDown") s = Math.min(SLOTS - 1, s + 1);
    else if (e.key === "ArrowLeft") d = Math.max(0, d - 1);
    else if (e.key === "ArrowRight") d = d + 1;
    else return;
    e.preventDefault();
    if (d + visible > count) setCount((c) => c + CHUNK);
    setFocusCell({ d, s });
    // 移動先の枠が表示範囲に収まるようにスクロールしてからフォーカスする
    const el = scrollRef.current;
    if (el) {
      if (d < firstRef.current) goTo(d);
      else if (d >= firstRef.current + visible) goTo(d - visible + 1);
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
  const nowSlot = Math.ceil((Date.now() - zonedToUtc(today, 0, 0, tz).getTime()) / 60000 / STEP);
  const defaultSlot =
    defaultDay === todayIndex ? Math.min(SLOTS - 1, Math.max(INITIAL_HOUR * (60 / STEP), nowSlot)) : INITIAL_HOUR * (60 / STEP);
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
  const monthLabel =
    firstDay.y === lastDay.y && firstDay.m === lastDay.m
      ? `${firstDay.y}年${firstDay.m}月`
      : firstDay.y === lastDay.y
        ? `${firstDay.y}年${firstDay.m}–${lastDay.m}月`
        : `${firstDay.y}年${firstDay.m}月–${lastDay.y}年${lastDay.m}月`;

  return (
    <div className="cal">
      <div className="cal-nav">
        <button type="button" className="secondary" onClick={() => goTo(first - visible)} disabled={first === 0} aria-label="前の期間">
          ←
        </button>
        <button
          type="button"
          className="secondary"
          onClick={() => goTo(dayDiff(start, narrow ? today : startOfWeek(today)))}
        >
          今日
        </button>
        <button type="button" className="secondary" onClick={() => goTo(first + visible)} aria-label="次の期間">
          →
        </button>
        <span className="cal-month" aria-live="polite">
          {monthLabel}
        </span>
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
        onKeyDown={onKeyDown}
        style={{ scrollPaddingLeft: TIME_W }}
      >
        <div className="cal-inner" style={{ width: TIME_W + count * dayWidth }}>
          <div className="cal-timecol" style={{ width: TIME_W }}>
            <div className="cal-corner" />
            <div className="cal-times" style={{ height: SLOTS * row }}>
              {Array.from({ length: 24 }, (_, h) => (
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
                  isToday={key === todayKey}
                  active={active}
                  interactive={Boolean(onCellClick)}
                  nowMinute={nowMinute}
                  tabSlot={i === tabDay ? tabSlot : -1}
                  items={dayItems}
                  itemsSig={dayItems
                    .map((it) => `${it.key}|${it.clickable}|${it.tone}|${it.best}|${it.text}|${it.sub}|${it.pressed}|${it.ariaLabel}|${it.start.getTime()}|${it.end.getTime()}`)
                    .join(";")}
                  busy={dayBusy}
                  busySig={dayBusy.map(([s, e]) => `${s}-${e}`).join(";")}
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

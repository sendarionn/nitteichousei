"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { addDays, civilKey, civilOf, formatDuration, formatEventRange, formatTime, overlaps, zonedToUtc } from "@/lib/time.ts";
import { DURATION_STEP, DURATIONS, MAX_FUTURE_MS, MAX_SLOTS } from "@/lib/validate.ts";
import { allDayStartsInRange, intersectsRange, planAdd, rangeWindows, startsInRange } from "@/lib/range-select.ts";
import { excluded, filters, hitsExcluded, type Filter } from "@/lib/exclusions.ts";
import { busyCheckRanges } from "./candidateRange.ts";
import { useBusyWindow, useGoogle } from "./google.ts";
import { GoogleBar } from "./GoogleBar.tsx";
import { shareCreatedEvent } from "./share.ts";
import { TrashIcon } from "./icons.tsx";
import { WeekCalendar, type CalRange } from "./WeekCalendar.tsx";

function toWindow({ start, end }: { start: string; end: string }): [number, number] {
  return [Date.parse(start), Date.parse(end)];
}

const BUSY_MESSAGE = "Googleカレンダーの予定と重複しています";
const OVERLAP_MESSAGE = "既存の候補と重なるため追加できません";
const CHECK_MESSAGE = "空き状況を確認できません。再試行するか、Googleカレンダーとの連携を解除してください";
const DRAFT_KEY = "nc:draft";
// 旧形式の下書きに含まれる description は読み捨てる
const TITLE_LIMIT = 100;
const TITLE_CHIPS = [
  "飲み会", "食事", "ランチ", "会議", "打ち合わせ", "集合",
  "旅行", "遊び", "勉強会", "面談", "定例", "イベント",
];

type Draft = { exclusions?: Filter[]; title?: string; duration?: number; allDay?: boolean; starts?: string[] };

const minDuration = DURATIONS[0];
const maxDuration = DURATIONS[DURATIONS.length - 1];

function durationPosition(minutes: number) {
  return `${((minutes - minDuration) / (maxDuration - minDuration)) * 100}%`;
}

// ドラッグ中は各目盛りの前後5分で目盛りに留め、30分刻みの選択境界までに滑らかに離す。
function magneticRatio(ratio: number, previous: number | null) {
  const position = Math.max(0, Math.min(1, ratio));
  const range = maxDuration - minDuration;
  const minutes = minDuration + position * range;
  const mark = minDuration + Math.round((minutes - minDuration) / DURATION_STEP) * DURATION_STEP;
  const distance = Math.abs(minutes - mark);
  const hold = 5;
  const boundary = DURATION_STEP / 2;
  if (distance >= boundary) return position;
  if (distance <= hold) return (mark - minDuration) / range;

  const approaching = previous !== null && Math.abs(minDuration + previous * range - mark) > distance;
  const t = (distance - hold) / (boundary - hold);
  // 目盛りに近づく段階から指より先につまみを寄せ、離れる側は従来の抵抗感を保つ。
  const release = t * t * (3 - 2 * t);
  const weight = approaching ? release * release : release;
  return (mark - minDuration + (minutes - mark) * weight) / range;
}

// 同じ操作を繰り返しても、対象の揺れだけを最初から再生する。
function shake(target: Element | null | undefined) {
  if (!target) return;
  target.setAttribute("data-rejected", "");
  const animation = target.getAnimations().find((a) => a instanceof CSSAnimation && a.animationName === "reject");
  const clear = () => target.removeAttribute("data-rejected");
  if (!animation) return clear();
  animation.currentTime = 0;
  animation.onfinish = animation.oncancel = clear;
}

export function CreateForm({ origin, googleEnabled }: { origin: string; googleEnabled: boolean }) {
  const formRef = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const [tz, setTz] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [chip, setChip] = useState<{ word: string; start: number; spaced: boolean } | null>(null);
  const [titleMissing, setTitleMissing] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const usedDrag = useRef(false);
  const [duration, setDuration] = useState(60);
  const [previousDuration, setPreviousDuration] = useState<number | null>(null);
  const lastSlide = useRef(-Infinity);
  const [allDay, setAllDay] = useState(false);
  const [exclusions, setExclusions] = useState<Filter[]>([]);
  const trackRef = useRef<HTMLDivElement>(null);
  const lastPointerRatio = useRef<number | null>(null);
  const durationRef = useRef<HTMLInputElement>(null);
  const [starts, setStarts] = useState<number[]>([]);
  const noticeRef = useRef<HTMLParagraphElement>(null);
  const [notice, setNotice] = useState<{ text: string } | null>(null);
  function setMessage(text: string | null) {
    setNotice(text ? { text } : null);
  }
  useEffect(() => {
    if (!notice) return;
    if (notice.text === BUSY_MESSAGE) shake(noticeRef.current);
    const timer = window.setTimeout(() => setNotice(null), notice.text === OVERLAP_MESSAGE ? 2200 : 4000);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [drag, setDrag] = useState<CalRange | null>(null);
  const [range, setRange] = useState<{ min: Date; max: Date } | null>(null);
  const google = useGoogle();
  const windowData = useBusyWindow(google, range);
  const busy = windowData?.busy ?? [];
  const busyWindows = busy.map(toWindow);

  useEffect(() => {
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC");
    // Google認証から戻ったときに入力内容を復元する
    const raw = sessionStorage.getItem(DRAFT_KEY);
    if (raw) {
      sessionStorage.removeItem(DRAFT_KEY);
      try {
        const d = JSON.parse(raw) as Draft;
        if (typeof d.title === "string") setTitle(d.title);
        if (typeof d.duration === "number" && DURATIONS.includes(d.duration)) setDuration(d.duration);
        if (typeof d.allDay === "boolean") setAllDay(d.allDay);
        if (Array.isArray(d.exclusions)) setExclusions(filters.filter((f) => d.exclusions?.includes(f)));
        if (Array.isArray(d.starts)) setStarts(d.starts.map((s) => new Date(s).getTime()).filter((t) => t > Date.now()));
      } catch {}
    }
  }, []);

  const saveDraft = () => {
    const d: Draft = { exclusions, title, duration, allDay, starts: starts.map((t) => new Date(t).toISOString()) };
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(d));
  };

  const ms = (allDay ? 1440 : duration) * 60000;
  const allDayEnd = (t: number) => zonedToUtc(addDays(civilOf(new Date(t), tz!), 1), 0, 0, tz!).getTime();
  const sorted = [...starts].sort((a, b) => a - b);

  const endOf = (t: number) => allDay ? allDayEnd(t) : t + ms;

  function toggleFilter(filter: Filter) {
    const next = exclusions.includes(filter) ? exclusions.filter((f) => f !== filter) : [...exclusions, filter];
    const keep = starts.filter((t) => !hitsExcluded(t, endOf(t), tz!, next));
    const count = starts.length - keep.length;
    if (count && !window.confirm(`${filter}を除外すると、選択中の候補が${count}件削除されます。除外しますか？`)) return;
    setStarts(keep);
    setExclusions(next);
    setMessage(null);
  }

  function blocked(t: number) {
    if (hitsExcluded(t, endOf(t), tz!, exclusions)) return "除外した日と重なるため選択できません";
    if (google.status === "loading") return "連携状態を確認中です。少し待ってから選択してください";
    if (google.status === "connected") {
      if (!windowData || t < windowData.from || t >= windowData.to || endOf(t) > windowData.to) {
        return google.notice ? CHECK_MESSAGE : "空き状況を確認中です。少し待ってから選択してください";
      }
      if (intersectsRange(t, endOf(t), busyWindows)) return BUSY_MESSAGE;
    }
    return null;
  }

  function toggle(start: Date, past = false) {
    if (past) return setMessage("過去の日時は選択できません");
    const t = allDay ? zonedToUtc(civilOf(start, tz!), 0, 0, tz!).getTime() : start.getTime();
    const hit = starts.find((s) => allDay ? civilKey(civilOf(new Date(s), tz!)) === civilKey(civilOf(new Date(t), tz!)) : t === s || (t > s && t < s + ms));
    if (hit !== undefined) {
      setStarts(starts.filter((s) => s !== hit));
      setMessage(null);
      return;
    }
    if (t > Date.now() + MAX_FUTURE_MS) {
      setMessage("候補日時は1年先まで選択できます");
      return;
    }
    if (starts.length >= MAX_SLOTS) return setMessage(`候補日時は${MAX_SLOTS}件まで選択できます`);
    const reason = blocked(t);
    if (reason) return setMessage(reason);
    const conflict = !allDay ? starts.find((s) => overlaps(t, t + ms, s, s + ms)) : undefined;
    if (conflict !== undefined) {
      shake(formRef.current?.querySelector(`[data-item="${conflict}"]`));
      setMessage(OVERLAP_MESSAGE);
      return;
    }
    setStarts([...starts, t]);
    setMessage(null);
  }

  function dragPlan(r: CalRange) {
    const windows = rangeWindows(r, tz!);
    if (r.originKey !== null) return { remove: starts.filter((t) => intersectsRange(t, endOf(t), windows)), add: [] as number[] };
    let reason: string | null = null;
    const candidates = allDay ? allDayStartsInRange(r, tz!) : startsInRange(r, duration, tz!);
    const allowed: number[] = [];
    for (const t of candidates) {
      if (starts.includes(t)) continue;
      const problem = blocked(t);
      if (problem) reason = problem;
      else allowed.push(t);
    }
    if (allDay) {
      const add = allowed.filter((t) => allDayEnd(t) > Date.now() && t <= Date.now() + MAX_FUTURE_MS);
      if (!reason && starts.length >= MAX_SLOTS) reason = `候補日時は${MAX_SLOTS}件まで選択できます`;
      if (!reason && !add.length) reason = allowed.length ? "本日から1年先までの日付を選択してください" : OVERLAP_MESSAGE;
      return { remove: [] as number[], add: add.slice(0, Math.max(0, MAX_SLOTS - starts.length)), reason };
    }
    const { add, overlap, past, future, limit } = planAdd(starts, allowed, ms, {
      now: Date.now(),
      maxFutureMs: MAX_FUTURE_MS,
      maxSlots: MAX_SLOTS,
    });
    if (!add.length && !reason) {
      if (!candidates.length) reason = "所要時間以上の範囲を選択してください";
      else if (limit) reason = `候補日時は${MAX_SLOTS}件まで選択できます`;
      else if (overlap || !allowed.length) reason = OVERLAP_MESSAGE;
      else if (past) reason = "過去の日時は選択できません";
      else if (future) reason = "候補日時は1年先まで選択できます";
    }
    return { remove: [] as number[], add, reason };
  }

  function commitRange(r: CalRange) {
    const p = dragPlan(r);
    if (r.originKey === null && p.add.length > 0) usedDrag.current = true;
    setStarts(r.originKey !== null ? starts.filter((t) => !p.remove.includes(t)) : [...starts, ...p.add]);
    setDrag(null);
    if (p.reason === BUSY_MESSAGE && p.add.length) {
      setMessage("Googleカレンダーの予定と重なる候補を除いて追加しました");
    } else {
      setMessage(p.reason ?? null);
    }
  }

  // rangeの値は30分刻みのまま、ドラッグ中の描画だけを連続的に更新する。
  function followPointer(e: React.PointerEvent<HTMLInputElement>) {
    if (!e.isPrimary || !(e.buttons & 1) || (allDay && starts.length)) return;
    const input = e.currentTarget;
    const field = input.parentElement!;
    const track = input.getBoundingClientRect();
    const thumb = parseFloat(getComputedStyle(input).getPropertyValue("--thumb-width"));
    const ratio = (e.clientX - track.left - thumb / 2) / (track.width - thumb);
    if (ratio === lastPointerRatio.current) return;
    field.style.setProperty("--drag-ratio", String(magneticRatio(ratio, lastPointerRatio.current)));
    lastPointerRatio.current = ratio;
    field.dataset.dragging = "";
  }

  function snapDuration(input: HTMLInputElement) {
    const field = input.parentElement!;
    lastPointerRatio.current = null;
    field.style.removeProperty("--drag-ratio");
    delete field.dataset.dragging;
  }

  function canChangeDayMode(target: HTMLElement) {
    if (!starts.length) return true;
    shake(target === durationRef.current ? trackRef.current : target);
    setMessage("終日の設定を変更する前に候補日時を削除してください");
    return false;
  }

  function updateTitle(value: string) {
    setTitle(value);
    if (titleMissing && value.trim()) {
      setTitleMissing(false);
      setError(null);
    }
  }

  function editTitle(value: string) {
    // チップの前後は自由に編集できる。語そのものを編集したら通常の文字列に戻す。
    if (chip) {
      const end = chip.start + chip.word.length;
      if (!value.startsWith(title.slice(0, end))) {
        if (value.endsWith(title.slice(chip.start))) {
          const start = chip.start + value.length - title.length;
          setChip({ ...chip, start, spaced: chip.spaced && value[start - 1] === " " });
        } else {
          setChip(null);
        }
      }
    }
    updateTitle(value);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!title.trim()) {
      setTitleMissing(true);
      titleRef.current?.focus();
      shake(titleRef.current);
      return setError("イベント名を入力してください");
    }
    if (starts.length === 0) return setError("候補日時を1つ以上選択してください");
    setSubmitting(true);
    try {
      // 認証から復元した下書き・表示外の候補・選択後の予定変更も確認する。
      if (google.status === "connected") {
        for (const { from, to } of busyCheckRanges(sorted, endOf)) {
          const latest = await google.fetchBusy(new Date(from), new Date(to));
          if (!latest) throw new Error(CHECK_MESSAGE);
          const windows = latest.map(toWindow);
          const conflict = sorted.find((t) => intersectsRange(t, endOf(t), windows));
          if (conflict !== undefined) {
            const when = formatEventRange(new Date(conflict), new Date(endOf(conflict)), tz!, allDay);
            throw new Error(`${when} はGoogleカレンダーの予定と重なります。候補を変更してください`);
          }
        }
      }
      const r = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          durationMinutes: duration,
          allDay,
          timezone: tz,
          starts: sorted.map((t) => new Date(t).toISOString()),
          // 利用状況: ドラッグで候補を追加したか（件数の集計のみに使う）
          meta: { drag: usedDrag.current },
        }),
      });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "作成できませんでした");
      const path = `/e/${j.id}`;
      shareCreatedEvent(origin + path);
      router.push(path);
    } catch (err) {
      setError((err as Error).message);
      setSubmitting(false);
    }
  }

  const candidateTools = (
    <div className="candidate-tools">
      <GoogleBar google={google} beforeLeave={saveDraft} reserveSpace={googleEnabled} />
      <div className="day-filters">
        {filters.map((filter) => (
          <button key={filter} type="button" className={exclusions.includes(filter) ? "primary" : "secondary"}
            aria-pressed={exclusions.includes(filter)} onClick={() => toggleFilter(filter)}>
            {filter}を除外
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <form ref={formRef} onSubmit={submit} noValidate>
      <div className="phase-card">
        <label className="phase-title" htmlFor="title">イベント名</label>
        <input
          id="title"
          ref={titleRef}
          value={title}
          maxLength={TITLE_LIMIT}
          required
          aria-required="true"
          aria-invalid={titleMissing || undefined}
          onChange={(e) => editTitle(e.target.value)}
        />
        <div className="title-chips">
          {TITLE_CHIPS.map((word) => {
            const pressed = chip?.word === word;
            const spaced = !chip && title.length > 0 && !/\s$/.test(title);
            const prefix = chip ? "" : title + (spaced ? " " : "");
            const next = chip && pressed
              ? title.slice(0, chip.start - Number(chip.spaced)) + title.slice(chip.start + chip.word.length)
              : prefix + word;
            return (
              <button
                key={word}
                type="button"
                aria-pressed={pressed}
                disabled={next.length > TITLE_LIMIT}
                onClick={() => {
                  setChip(pressed ? null : { word, start: prefix.length, spaced });
                  updateTitle(next);
                }}
              >
                {word}
              </button>
            );
          })}
        </div>
      </div>
      <div className="phase-card duration-field" role="group" aria-labelledby="duration-label"
        style={{ "--snap-ratio": (duration - minDuration) / (maxDuration - minDuration) } as React.CSSProperties}
      >
        <label id="duration-label" className="phase-title" htmlFor="duration">所要時間</label>
        <div className="duration-readout">
          <button
            type="button"
            aria-label={allDay ? "終日" : `${duration / 60}時間`}
            onClick={() => durationRef.current?.focus()}
          >
            {allDay ? "終日" : (
              <>
                <span className="duration-digits">
                  <span key={duration} className={previousDuration === null ? undefined : previousDuration < duration ? "roll-up" : "roll-down"}>
                    {previousDuration !== null && <span aria-hidden="true" className="duration-old" data-value={previousDuration / 60} />}
                    {duration / 60}
                  </span>
                </span>時間
              </>
            )}
          </button>
        </div>
        <input
          ref={durationRef}
          id="duration"
          className="duration-slider"
          type="range"
          min={minDuration}
          max={maxDuration}
          step={DURATION_STEP}
          value={duration}
          aria-valuetext={allDay ? "終日" : formatDuration(duration)}
          onPointerDown={(e) => {
            if (!e.isPrimary || e.button !== 0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            followPointer(e);
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.parentElement?.hasAttribute("data-dragging")) followPointer(e);
          }}
          onLostPointerCapture={(e) => snapDuration(e.currentTarget)}
          onPointerCancel={(e) => snapDuration(e.currentTarget)}
          onPointerUp={(e) => {
            snapDuration(e.currentTarget);
            // 直前の所要時間と同じ位置のタップでは change が発生しない。
            if (e.button === 0 && allDay && !starts.length) {
              setAllDay(false);
              setMessage(null);
            }
          }}
          onChange={(e) => {
            if (allDay && !canChangeDayMode(e.currentTarget)) return;
            const next = Number(e.target.value);
            if (next > duration && sorted.some((t, i) => i > 0 && sorted[i - 1] + next * 60000 > t)) {
              snapDuration(e.currentTarget);
              shake(trackRef.current);
              return setMessage(OVERLAP_MESSAGE);
            }
            if (next > duration && starts.some((t) => hitsExcluded(t, t + next * 60000, tz!, exclusions))) {
              snapDuration(e.currentTarget);
              shake(trackRef.current);
              return setMessage("除外した日と重なるため所要時間を延ばせません");
            }
            if (next > duration && starts.some((t) => intersectsRange(t, t + next * 60000, busyWindows))) {
              snapDuration(e.currentTarget);
              shake(trackRef.current);
              return setMessage("Googleカレンダーの予定と重なるため所要時間を延ばせません");
            }
            setAllDay(false);
            // 連続操作では途中の数字を送らず、最新値に切り替える。
            const now = performance.now();
            setPreviousDuration(allDay || now - lastSlide.current < 90 ? null : duration);
            lastSlide.current = now;
            setDuration(next);
            setMessage(null);
          }}
        />
        <div ref={trackRef} className="duration-track" aria-hidden />
        <div className="duration-scale" aria-hidden>
          {DURATIONS.map((minutes) => (
            <span key={minutes} style={{ left: durationPosition(minutes) }}>{minutes % 60 === 0 ? minutes / 60 : null}</span>
          ))}
        </div>
        <label className="label all-day-label" htmlFor="all-day">終日</label>
        <button id="all-day" type="button" role="switch" aria-checked={allDay} className="all-day-switch" onClick={(event) => {
          if (!canChangeDayMode(event.currentTarget)) return;
          setPreviousDuration(null);
          setAllDay((v) => !v);
          setMessage(null);
        }}><span /></button>
      </div>

      <div ref={google.calendarPanel} className="phase-card" role="group" aria-labelledby="candidate-label">
        <span id="candidate-label" className="phase-title">候補日時</span>
        {tz ? (
          <WeekCalendar
            toolbar={candidateTools}
            isExcluded={(day) => excluded(day, exclusions)}
            tz={tz}
            allDay={allDay}
            busy={busy}
            onCellClick={toggle}
            onRangeChange={(min, max) => setRange({ min, max })}
            onRangePreview={setDrag}
            onRangeCommit={commitRange}
            items={(() => {
              const p = drag ? dragPlan(drag) : { add: [], remove: [] };
              return [
                ...sorted.map((t) => ({
              key: String(t),
              start: new Date(t),
              end: new Date(endOf(t)),
              text: allDay ? "終日" : formatTime(new Date(t), tz),
              tone: "selected" as const,
              preview: p.remove.includes(t) ? ("remove" as const) : undefined,
              onClick: () => toggle(new Date(t)),
              ariaLabel: `${formatEventRange(new Date(t), new Date(endOf(t)), tz, allDay)} を候補から削除`,
                })),
                ...p.add.map((t) => ({
                  key: `ghost-${t}`,
                  start: new Date(t),
                  end: new Date(endOf(t)),
                  text: allDay ? "終日" : formatTime(new Date(t), tz),
                  tone: "ghost" as const,
                })),
              ];
            })()}
          />
        ) : (
          // 端末のタイムゾーン確定前も、ツールバーの折り返しを含めて高さを確保する。
          <div className="cal" style={{ visibility: "hidden" }} aria-hidden="true">
            {candidateTools}
            <div className="cal-scroll" />
          </div>
        )}
      </div>

      {notice && (
        <p ref={noticeRef} className="selection-alert" role="alert">
          {notice.text}
        </p>
      )}
      {tz && sorted.length > 0 && (
        <div className="phase-card" role="group" aria-labelledby="selected-label">
          <span id="selected-label" className="phase-title">選択中の候補（{sorted.length}件）</span>
          <ul className="slot-list">
            {sorted.map((t) => (
              <li key={t}>
                <span>{formatEventRange(new Date(t), new Date(endOf(t)), tz, allDay)}</span>
                <button
                  type="button"
                  className="icon-button plain"
                  aria-label={`${formatEventRange(new Date(t), new Date(endOf(t)), tz, allDay)} を削除`}
                  onClick={() => setStarts(starts.filter((s) => s !== t))}
                >
                  <TrashIcon />
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="primary" disabled={submitting || google.status === "loading"}>
        {submitting ? "作成中…" : "作成"}
      </button>
    </form>
  );
}

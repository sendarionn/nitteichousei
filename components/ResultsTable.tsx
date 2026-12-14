import { useEffect, useRef } from "react";
import { formatEventRange } from "@/lib/time.ts";
import { bestSlotIds, type PublicEvent } from "@/lib/types.ts";

// 保存前もカレンダーの選択を自分の行と合計に反映する
export type SelfRow = {
  participantId: string | null; // 登録済みなら自分のID（他の参加者の行から除く）
  selected: ReadonlySet<string>;
  answered: boolean;
  counts: Record<string, number>; // 自分の現在の選択を含む参加人数
};

// 候補日時ごとの参加人数。最多の候補は人数の反転表示と太字で示す
// 未回答（名前のみ登録）の参加者は行見出しと各セルで区別する
type Props = {
  ev: PublicEvent;
  self: SelfRow;
  targetId?: string;
  onTargetChange: (id: string) => void;
  busyIds: ReadonlySet<string>;
};

export function ResultsTable({ ev, self, targetId, onTargetChange, busyIds }: Props) {
  const t = self.counts;
  const best = bestSlotIds(t);
  const others = ev.participants.filter((p) => p.id !== self.participantId);
  const wrap = useRef<HTMLDivElement>(null);
  const target = useRef<HTMLTableCellElement>(null);
  // 登録先が変わったら固定列を避け、表だけを横スクロールする。
  useEffect(() => {
    const box = wrap.current;
    const cell = target.current;
    if (!box || !cell) return;
    const left = box.getBoundingClientRect().left;
    const fixed = cell.parentElement?.firstElementChild?.clientWidth ?? 0;
    const rect = cell.getBoundingClientRect();
    if (rect.left < left + fixed) box.scrollLeft += rect.left - left - fixed;
    else if (rect.right > left + box.clientWidth) box.scrollLeft += rect.right - left - box.clientWidth;
  }, [targetId]);
  const unanswered = others.filter((p) => !p.answered).length + (self.participantId && !self.answered ? 1 : 0);
  // 自分の未回答（-）は、選択も保存済みの回答もない場合だけ
  const selfBlank = !self.answered && self.selected.size === 0;
  const slots = ev.slots.map((s) => ({
    id: s.id,
    when: formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay),
  }));
  return (
    <>
      {unanswered > 0 && <p className="meta">未回答 {unanswered}人</p>}
      <div className="table-wrap" ref={wrap}>
        <table className="results">
          <thead>
            <tr>
              <th scope="col" aria-label="投票者" />
              {slots.map(({ id, when }) => {
                const active = id === targetId;
                const label = <When text={when} />;
                return (
                  <th key={id} scope="col" ref={active ? target : null} className={active ? "calendar-target" : undefined}>
                    {best.size > 1 && best.has(id) ? (
                      <button
                        type="button"
                        className="calendar-option"
                        aria-label={`${when} をGoogleカレンダーの登録先に選択`}
                        aria-pressed={active}
                        onClick={() => onTargetChange(id)}
                      >
                        {label}
                      </button>
                    ) : (
                      <>
                        {active && <span className="visually-hidden">登録先 </span>}
                        {label}
                      </>
                    )}
                    {busyIds.has(id) && <span className="sub">予定あり</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            <tr className="totals">
              <th scope="row">合計</th>
              {slots.map(({ id }) => (
                <td key={id} data-calendar-target={id === targetId || undefined}>
                  {best.has(id) && <span className="visually-hidden">最多 </span>}
                  <span className={best.has(id) ? "best-count" : undefined}>{t[id]}</span>
                </td>
              ))}
            </tr>
            <tr>
              <th scope="row">
                自分
                {!self.answered && <span className="sub">未回答</span>}
              </th>
              {slots.map(({ id }) => (
                <Answer key={id} target={id === targetId} available={selfBlank ? null : self.selected.has(id)} />
              ))}
            </tr>
            {others.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="name">
                  {p.name}
                  {!p.answered && <span className="sub">未回答</span>}
                </th>
                {slots.map(({ id }) => (
                  <Answer key={id} target={id === targetId} available={p.answered ? p.available.includes(id) : null} />
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function Answer({ available, target }: { available: boolean | null; target: boolean }) {
  if (available === null) return <td data-calendar-target={target || undefined} className="mark-none" aria-label="未回答">-</td>;
  return (
    <td data-calendar-target={target || undefined} className={available ? undefined : "mark-no"} aria-label={available ? "参加" : "不参加"}>
      {available ? "○" : "×"}
    </td>
  );
}

// 「12/15(火) 10:00–11:00」を日付と時刻に分け、2行で表示する
function When({ text }: { text: string }) {
  const i = text.indexOf(" ");
  if (i < 0) return <>{text}</>;
  return (
    <>
      <span className="when-date">{text.slice(0, i)}</span> <span className="when-time">{text.slice(i + 1)}</span>
    </>
  );
}

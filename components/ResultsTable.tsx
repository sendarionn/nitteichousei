import { formatEventRange } from "@/lib/time.ts";
import { bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";

// 日程調整ページで自分の列を編集するための状態。VoteForm の選択状態と保存処理を共用する
export type SelfColumn = {
  participantId: string | null; // 登録済みなら自分のID（他の参加者の列から除く）
  selected: ReadonlySet<string>;
  answered: boolean;
  counts: Record<string, number>; // 自分の現在の選択を含む参加人数
  onToggle: (slotId: string) => void;
};

// 候補日時ごとの参加人数。最多の候補は★と太字で示す
// 未回答（名前のみ登録）の参加者は列見出しと各セルで区別する
// self を渡すと、日時・参加人数に続けて自分の列を置き、セルの押下で参加・不参加を切り替える
export function ResultsTable({ ev, self }: { ev: PublicEvent; self?: SelfColumn }) {
  const t = self ? self.counts : tally(ev);
  const best = ev.status === "open" ? bestSlotIds(t) : new Set<string>();
  const others = self ? ev.participants.filter((p) => p.id !== self.participantId) : ev.participants;
  if (!self && others.length === 0) return <p className="muted">まだ回答はありません</p>;
  let answered = others.filter((p) => p.answered).length;
  let unanswered = others.length - answered;
  if (self?.participantId) {
    if (self.answered) answered++;
    else unanswered++;
  }
  // 自分の未回答（-）は、選択も保存済みの回答もない場合だけ
  const selfBlank = self && !self.answered && self.selected.size === 0;
  return (
    <>
      <p className="meta">
        回答 {answered}人{unanswered > 0 && ` ・ 未回答 ${unanswered}人`}
      </p>
      <div className="table-wrap">
        <table className={`results${self ? " results-vote" : ""}`}>
          <thead>
            <tr>
              <th scope="col" className="sticky">
                日時
              </th>
              <th scope="col" className="num">
                参加
              </th>
              {self && (
                <th scope="col" className="self">
                  自分
                  {!self.participantId ? <span className="sub">未登録</span> : !self.answered && <span className="sub">未回答</span>}
                </th>
              )}
              {others.map((p) => (
                <th key={p.id} scope="col" className={`name${p.answered ? "" : " unanswered"}`}>
                  {p.name}
                  {!p.answered && <span className="sub">未回答</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {ev.slots.map((s) => {
              const isBest = best.has(s.id);
              const isConfirmed = ev.confirmedSlotId === s.id;
              const when = formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay);
              const on = self?.selected.has(s.id) ?? false;
              return (
                <tr key={s.id} className={isBest || isConfirmed ? "best" : undefined}>
                  <th scope="row" className="sticky">
                    {isConfirmed && <span className="tag">確定</span>}
                    {isBest && <span aria-label="最多">★ </span>}
                    <When text={when} />
                  </th>
                  <td className="num">{t[s.id]}</td>
                  {self && (
                    <td className="self">
                      <button
                        type="button"
                        className={`self-mark${on ? " on" : ""}`}
                        aria-pressed={on}
                        aria-label={`${when} ${on ? "参加" : selfBlank ? "未回答" : "不参加"}`}
                        onClick={() => self.onToggle(s.id)}
                      >
                        {on ? "✓" : selfBlank ? "-" : "×"}
                      </button>
                    </td>
                  )}
                  {others.map((p) => {
                    if (!p.answered)
                      return (
                        <td key={p.id} className="mark mark-none" aria-label="未回答">
                          -
                        </td>
                      );
                    const yes = p.available.includes(s.id);
                    return (
                      <td key={p.id} className={`mark${yes ? "" : " mark-no"}`} aria-label={yes ? "参加" : "不参加"}>
                        {yes ? "○" : "×"}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </>
  );
}

// 「12/15(火) 10:00–11:00」を日付と時刻に分け、狭い画面では2行で表示する
function When({ text }: { text: string }) {
  const i = text.indexOf(" ");
  if (i < 0) return <>{text}</>;
  return (
    <>
      <span className="when-date">{text.slice(0, i)}</span> <span className="when-time">{text.slice(i + 1)}</span>
    </>
  );
}

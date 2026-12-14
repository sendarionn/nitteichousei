import { formatEventRange } from "@/lib/time.ts";
import { bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";

// 日程調整ページで自分の行を編集するための状態。VoteForm の選択状態と保存処理を共用する
export type SelfRow = {
  participantId: string | null; // 登録済みなら自分のID（他の参加者の行から除く）
  selected: ReadonlySet<string>;
  answered: boolean;
  counts: Record<string, number>; // 自分の現在の選択を含む参加人数
  onToggle: (slotId: string) => void;
};

// 候補日時ごとの参加人数。最多の候補は人数の反転表示と太字で示す
// 未回答（名前のみ登録）の参加者は行見出しと各セルで区別する
// self を渡すと、日時・参加人数に続けて自分の行を置き、セルの押下で参加・不参加を切り替える
export function ResultsTable({ ev, self }: { ev: PublicEvent; self?: SelfRow }) {
  const t = self ? self.counts : tally(ev);
  const best = bestSlotIds(t);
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
  const slots = ev.slots.map((s) => ({
    id: s.id,
    when: formatEventRange(new Date(s.start), new Date(s.end), ev.timezone, ev.allDay),
  }));
  return (
    <>
      <p className="meta">
        回答 {answered}人{unanswered > 0 && ` ・ 未回答 ${unanswered}人`}
      </p>
      <div className="table-wrap">
        <table className="results">
          <thead>
            <tr>
              <th scope="col" aria-label="投票者" />
              {slots.map(({ id, when }) => (
                <th key={id} scope="col"><When text={when} /></th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr className="totals">
              <th scope="row">合計</th>
              {slots.map(({ id }) => (
                <td key={id}>
                  {best.has(id) && <span className="visually-hidden">最多 </span>}
                  <span className={best.has(id) ? "best-count" : undefined}>{t[id]}</span>
                </td>
              ))}
            </tr>
            {self && (
              <tr>
                <th scope="row">
                  自分
                  {!self.answered && <span className="sub">未回答</span>}
                </th>
                {slots.map(({ id, when }) => {
                  const on = self.selected.has(id);
                  return (
                    <td key={id} className="self">
                      <button
                        type="button"
                        className={`self-mark${on ? " on" : ""}`}
                        aria-pressed={on}
                        aria-label={`${when} ${on ? "参加" : selfBlank ? "未回答" : "不参加"}`}
                        onClick={() => self.onToggle(id)}
                      >
                        {on ? "✓" : selfBlank ? "-" : "×"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            )}
            {others.map((p) => (
              <tr key={p.id}>
                <th scope="row" className="name">
                  {p.name}
                  {!p.answered && <span className="sub">未回答</span>}
                </th>
                {slots.map(({ id }) => {
                  if (!p.answered) return <td key={id} className="mark-none" aria-label="未回答">-</td>;
                  const yes = p.available.includes(id);
                  return (
                    <td key={id} className={yes ? undefined : "mark-no"} aria-label={yes ? "参加" : "不参加"}>
                      {yes ? "○" : "×"}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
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

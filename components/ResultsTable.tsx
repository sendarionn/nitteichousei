import { formatRange } from "@/lib/time.ts";
import { bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";

// 候補日時ごとの参加人数。最多の候補は★と太字で示す
// 未回答（名前のみ登録）の参加者は列見出しと各セルで区別する
export function ResultsTable({ ev }: { ev: PublicEvent }) {
  const t = tally(ev);
  const best = ev.status === "open" ? bestSlotIds(t) : new Set<string>();
  if (ev.participants.length === 0) return <p className="muted">まだ回答はありません</p>;
  const answered = ev.participants.filter((p) => p.answered).length;
  const unanswered = ev.participants.length - answered;
  return (
    <>
      <p className="meta">
        回答 {answered}人{unanswered > 0 && ` ・ 未回答 ${unanswered}人`}
      </p>
      <div className="table-wrap">
        <table className="results">
          <thead>
            <tr>
              <th scope="col" className="sticky">
                日時
              </th>
              <th scope="col" className="num">
                参加
              </th>
              {ev.participants.map((p) => (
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
              return (
                <tr key={s.id} className={isBest || isConfirmed ? "best" : undefined}>
                  <th scope="row" className="sticky">
                    {isConfirmed && <span className="tag">確定</span>}
                    {isBest && <span aria-label="最多">★ </span>}
                    <When text={formatRange(new Date(s.start), new Date(s.end), ev.timezone)} />
                  </th>
                  <td className="num">{t[s.id]}</td>
                  {ev.participants.map((p) => {
                    if (!p.answered)
                      return (
                        <td key={p.id} className="mark mark-none" aria-label="未回答">
                          -
                        </td>
                      );
                    const on = p.available.includes(s.id);
                    return (
                      <td key={p.id} className={`mark${on ? "" : " mark-no"}`} aria-label={on ? "参加" : "不参加"}>
                        {on ? "○" : "×"}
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

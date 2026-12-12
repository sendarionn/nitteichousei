import { formatRange } from "@/lib/time.ts";
import { ANSWER_LABEL, ANSWER_NAME, bestSlotIds, tally, type PublicEvent } from "@/lib/types.ts";

// 候補日時ごとの集計表。最多の候補は★と太字で示す
export function ResultsTable({ ev }: { ev: PublicEvent }) {
  const t = tally(ev);
  const best = ev.status === "open" ? bestSlotIds(t) : new Set<string>();
  if (ev.participants.length === 0) return <p className="muted">まだ回答はありません</p>;
  return (
    <div className="table-wrap">
      <table className="results">
        <thead>
          <tr>
            <th scope="col" className="sticky">
              日時
            </th>
            <th scope="col" className="num" title={ANSWER_NAME.yes}>
              ○
            </th>
            <th scope="col" className="num" title={ANSWER_NAME.maybe}>
              △
            </th>
            <th scope="col" className="num" title={ANSWER_NAME.no}>
              ×
            </th>
            {ev.participants.map((p) => (
              <th key={p.id} scope="col" className="name">
                {p.name}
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
                  {formatRange(new Date(s.start), new Date(s.end), ev.timezone)}
                </th>
                <td className="num">{t[s.id].yes}</td>
                <td className="num">{t[s.id].maybe}</td>
                <td className="num">{t[s.id].no}</td>
                {ev.participants.map((p) => {
                  const v = p.answers[s.id];
                  return (
                    <td key={p.id} className={`mark mark-${v ?? "none"}`} aria-label={v ? ANSWER_NAME[v] : "未回答"}>
                      {v ? ANSWER_LABEL[v] : "-"}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

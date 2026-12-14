"use client";

import { useCallback, useEffect, useState } from "react";
import type { Breakdown, PublicStats, Rate } from "@/lib/public-stats.ts";

type Period = "7" | "30" | "90" | "all" | "custom";
type Gran = "day" | "week" | "month";

const PERIODS: { v: Period; label: string }[] = [
  { v: "7", label: "7日" },
  { v: "30", label: "30日" },
  { v: "90", label: "90日" },
  { v: "all", label: "全期間" },
  { v: "custom", label: "指定" },
];
const GRANS: { v: Gran; label: string }[] = [
  { v: "day", label: "日" },
  { v: "week", label: "週" },
  { v: "month", label: "月" },
];

const nf = new Intl.NumberFormat("ja-JP");
const num = (n: number) => nf.format(n);
const pct = (r: number) => `${(r * 100).toFixed(1)}%`;
const fmtTime = (ms: number) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const dayOf = (ms: number) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date(ms));

// 母集団が少ない・データがない場合の表示（両者を区別する）
function Unavailable({ status, min }: { status: "none" | "few"; min: number }) {
  return <p className="meta">{status === "none" ? "データなし" : `対象が${min}件未満のため非表示`}</p>;
}

export function StatsDashboard() {
  const [period, setPeriod] = useState<Period>("30");
  const [gran, setGran] = useState<Gran>("day");
  const [from, setFrom] = useState(() => dayOf(Date.now() - 6 * 86400_000));
  const [to, setTo] = useState(() => dayOf(Date.now()));
  const [data, setData] = useState<PublicStats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (p: Period, g: Gran, f: string, t: string) => {
    setLoading(true);
    setError(null);
    try {
      const q = new URLSearchParams({ period: p, g });
      if (p === "custom") {
        q.set("from", f);
        q.set("to", t);
      }
      const r = await fetch(`/api/stats?${q}`);
      const j = (await r.json().catch(() => null)) as (PublicStats & { error?: string }) | null;
      if (!r.ok || !j) throw new Error(j?.error ?? "統計を取得できませんでした");
      setData(j);
    } catch (e) {
      setError(e instanceof TypeError ? "統計を取得できませんでした" : (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (period !== "custom") void load(period, gran, from, to);
    // 指定期間は「表示」ボタンで読み込む
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, gran, load]);

  return (
    <div className="stats">
      <h1>利用統計</h1>

      <div className="stats-controls">
        <div className="view-switch" role="group" aria-label="期間">
          {PERIODS.map((p) => (
            <button key={p.v} type="button" className={period === p.v ? "on" : undefined} aria-pressed={period === p.v} onClick={() => setPeriod(p.v)}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="view-switch" role="group" aria-label="集計単位">
          {GRANS.map((g) => (
            <button key={g.v} type="button" className={gran === g.v ? "on" : undefined} aria-pressed={gran === g.v} onClick={() => setGran(g.v)}>
              {g.label}
            </button>
          ))}
        </div>
      </div>
      {period === "custom" && (
        <form
          className="stats-custom"
          onSubmit={(e) => {
            e.preventDefault();
            void load("custom", gran, from, to);
          }}
        >
          <label>
            開始
            <input type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} required />
          </label>
          <label>
            終了
            <input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} required />
          </label>
          <button type="submit" className="primary">
            表示
          </button>
        </form>
      )}

      {error && <p className="error" role="alert">{error}</p>}
      {data && (
        <p className="meta" aria-live="polite">
          {data.period.from} 〜 {data.period.to}（日本時間）・集計 {fmtTime(data.generatedAt)}（10分ごとに更新）
          {loading && "・読み込み中"}
          <br />
          計測開始 {data.trackingSince ?? "記録なし"}（それ以前は記録していません）
        </p>
      )}
      {!data && !error && <p className="meta">読み込み中</p>}
      {data && <Body d={data} />}
    </div>
  );
}

function Body({ d }: { d: PublicStats }) {
  const c = d.cards;
  const e = d.events;
  const min = d.minGroup;
  return (
    <>
      <div className="stats-cards">
        <Card label="ページ閲覧（PV）" value={num(c.pv)} note="延べ表示回数。人数ではない" />
        <Card label="作成されたイベント" value={num(c.created)} />
        <Card label="投票した参加者" value={num(c.voters)} note="イベントごとの延べ人数" />
        <Card label="確定済みイベント（作成日基準）" value={num(c.confirmed)} />
        <RateCard label="日程確定率" r={e.confirmRate} min={min} note="期間内に作成されたイベントのうち、現時点で確定済み。最近作成された未確定のイベントを含む" />
        <RateCard label="投票のあったイベント" r={e.votedRate} min={min} note="期間内に作成されたイベントのうち、1人以上が回答" />
      </div>

      <section>
        <h2>推移</h2>
        <div className="stats-grid">
          <Series title="ページ閲覧（PV）" keys={d.series.keys} values={d.series.pv} />
          <Series title="作成されたイベント" keys={d.series.keys} values={d.series.created} />
          <Series title="投票した参加者" keys={d.series.keys} values={d.series.voters} />
          <Series title="確定済みイベント（作成日基準）" keys={d.series.keys} values={d.series.confirmed} />
        </div>
      </section>

      <section>
        <h2>作成 → 投票 → 確定</h2>
        <p className="hint">期間内に作成されたイベント（削除・保存期間切れのイベントを含む）。状態は集計時点のもの</p>
        {e.funnel.status === "ok" ? <Bars b={e.funnel} unit="件" base={e.funnel.total} min={min} /> : <Unavailable status={e.funnel.status} min={min} />}
      </section>

      <section>
        <h2>イベントの内訳</h2>
        <p className="hint">期間内に作成されたイベント単位。{min}件未満の区分は件数を伏せる</p>
        <div className="stats-grid">
          <Histogram title="参加者数（回答者）" b={e.participants} min={min} />
          <Histogram title="候補数" b={e.slots} min={min} />
          <Histogram title="所要時間（終日を除く）" b={e.duration} min={min} />
          <Histogram title="作成から確定まで" b={e.timeToConfirm} min={min} />
        </div>
        <ul className="stats-bars">
          <RateRow label="終日イベントの割合" unit="終日イベント ÷ 作成されたイベント" r={e.allDayRate} min={min} />
        </ul>
      </section>

      <section>
        <h2>機能の利用率</h2>
        <ul className="stats-bars">
          {d.features.map((f) => (
            <RateRow key={f.key} label={f.label} unit={f.unit} r={f.rate} min={min} />
          ))}
        </ul>
        <h3>カレンダー登録ボタンのクリック数（提供元別・延べ）</h3>
        {d.calClicks.status === "ok" ? <Bars b={d.calClicks} unit="回" min={min} /> : <Unavailable status={d.calClicks.status} min={min} />}
      </section>

      <section>
        <h2>端末・流入元</h2>
        <p className="hint">ページを直接開いたときの区分。流入元は外部から来た場合のみ</p>
        <div className="stats-grid">
          <div>
            <h3>端末</h3>
            {d.devices.status === "ok" ? <Bars b={d.devices} unit="回" min={min} /> : <Unavailable status={d.devices.status} min={min} />}
          </div>
          <div>
            <h3>流入元</h3>
            {d.inflow.status === "ok" ? <Bars b={d.inflow} unit="回" min={min} /> : <Unavailable status={d.inflow.status} min={min} />}
          </div>
        </div>
      </section>

      <section>
        <h2>アフィリエイト</h2>
        {d.affiliates.length === 0 ? (
          <p className="meta">未設定</p>
        ) : (
          <div className="stats-table">
            <table>
              <thead>
                <tr>
                  <th>枠</th>
                  <th>表示</th>
                  <th>クリック</th>
                  <th>クリック率</th>
                </tr>
              </thead>
              <tbody>
                {d.affiliates.map((a) => (
                  <tr key={a.id}>
                    <th>{a.id}</th>
                    <td>{num(a.views)}</td>
                    <td>{num(a.clicks)}</td>
                    <td>{a.ctr.status === "ok" ? pct(a.ctr.rate!) : a.ctr.status === "few" ? "非表示" : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Card({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="stats-card">
      <div className="stats-card-label">{label}</div>
      <div className="stats-card-value">{value}</div>
      {note && <div className="hint">{note}</div>}
    </div>
  );
}

function RateCard({ label, r, min, note }: { label: string; r: Rate; min: number; note: string }) {
  return (
    <div className="stats-card">
      <div className="stats-card-label">{label}</div>
      <div className="stats-card-value">{r.status === "ok" ? pct(r.rate!) : "—"}</div>
      <div className="hint">
        {r.status === "ok" ? `${num(r.num!)} / ${num(r.den!)} 件。` : r.status === "few" ? `対象が${min}件未満のため非表示。` : "データなし。"}
        {note}
      </div>
    </div>
  );
}

function Meter({ ratio }: { ratio: number }) {
  return (
    <div className="stats-meter" aria-hidden="true">
      <span style={{ width: `${Math.min(1, Math.max(0, ratio)) * 100}%` }} />
    </div>
  );
}

function RateRow({ label, unit, r, min }: { label: string; unit: string; r: Rate; min: number }) {
  return (
    <li>
      <div className="stats-bar-head">
        <span>{label}</span>
        <strong>{r.status === "ok" ? pct(r.rate!) : "—"}</strong>
      </div>
      <Meter ratio={r.status === "ok" ? r.rate! : 0} />
      <div className="hint">
        {unit}
        {r.status === "ok" ? `: ${num(r.num!)} / ${num(r.den!)}` : r.status === "few" ? `（対象が${min}件未満のため非表示）` : "（データなし）"}
      </div>
    </li>
  );
}

// 横棒（件数の比較）。base を渡すとその値に対する割合、なければ合計に対する割合を表示する
function Bars({ b, unit, base, min }: { b: Breakdown; unit: string; base?: number; min: number }) {
  const items = b.items ?? [];
  const max = Math.max(0, ...items.map((r) => r.count ?? 0));
  const total = base ?? b.total ?? 0;
  return (
    <ul className="stats-bars">
      {items.map((r) => (
        <li key={r.label}>
          <div className="stats-bar-head">
            <span>{r.label}</span>
            {r.count === null ? (
              <span className="muted">{min}件未満</span>
            ) : (
              <span>
                <strong>
                  {num(r.count)}
                  {unit}
                </strong>{" "}
                <span className="muted">{total > 0 ? pct(r.count / total) : "—"}</span>
              </span>
            )}
          </div>
          <Meter ratio={max > 0 && r.count !== null ? r.count / max : 0} />
        </li>
      ))}
    </ul>
  );
}

// 分布（縦棒）。値は各棒の上に表示し、色だけに頼らない。件数を伏せた区分は棒を描かない
function Histogram({ title, b, min }: { title: string; b: Breakdown; min: number }) {
  if (b.status !== "ok") {
    return (
      <figure className="stats-figure">
        <figcaption>{title}</figcaption>
        <Unavailable status={b.status} min={min} />
      </figure>
    );
  }
  const items = b.items ?? [];
  const max = Math.max(0, ...items.map((r) => r.count ?? 0));
  return (
    <figure className="stats-figure">
      <figcaption>
        {title}
        <span className="stats-series-value">{num(b.total ?? 0)}件</span>
      </figcaption>
      <div className="stats-hist" role="table" aria-label={title}>
        {items.map((r) => (
          <div key={r.label} className="stats-hist-col" role="row">
            <span className="stats-hist-value" role="cell">
              {r.count === null ? `<${min}` : num(r.count)}
            </span>
            <span className="stats-hist-track" aria-hidden="true">
              {r.count !== null && <span className="stats-hist-bar" style={{ height: `${max > 0 ? (r.count / max) * 100 : 0}%` }} />}
            </span>
            <span className="stats-hist-label" role="rowheader">
              {r.label}
            </span>
          </div>
        ))}
      </div>
    </figure>
  );
}

// 時系列（縦棒）。棒にポインターを合わせる・タップすると値を表示する
function Series({ title, keys, values }: { title: string; keys: string[]; values: number[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const total = values.reduce((a, v) => a + v, 0);
  const max = Math.max(0, ...values);
  const W = 320;
  const H = 120;
  const n = Math.max(1, values.length);
  const step = W / n;
  const gap = n > 1 ? Math.min(2, step * 0.3) : 0;
  const bw = Math.max(0.5, step - gap);
  const shown = hover !== null ? `${keys[hover]}: ${num(values[hover])}` : `合計 ${num(total)}`;
  return (
    <figure className="stats-figure">
      <figcaption>
        {title}
        <span className="stats-series-value" aria-live="polite">
          {shown}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="stats-series" role="img" aria-label={`${title} ${keys[0]}〜${keys[keys.length - 1]} 合計 ${total}、最大 ${max}`} onPointerLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="stats-axis" />
        {values.map((v, i) => {
          const h = max > 0 ? (v / max) * (H - 4) : 0;
          return (
            <g key={keys[i]} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
              <rect x={i * step + gap / 2} y={H - h} width={bw} height={h} rx={Math.min(2, bw / 2)} className={hover === i ? "stats-bar on" : "stats-bar"} />
            </g>
          );
        })}
      </svg>
      <div className="stats-series-axis" aria-hidden="true">
        <span>{keys[0]}</span>
        <span>最大 {num(max)}</span>
        <span>{keys[keys.length - 1]}</span>
      </div>
      <details className="stats-series-table">
        <summary>表で見る</summary>
        <div className="stats-table">
          <table>
            <tbody>
              {keys.map((k, i) => (
                <tr key={k}>
                  <th>{k}</th>
                  <td>{num(values[i])}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}

"use client";

import { useCallback, useEffect, useState } from "react";
import type { Dashboard } from "@/lib/dashboard.ts";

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
// 分母が0のときは率を出さない
const pct = (n: number, d: number) => (d > 0 ? `${((n / d) * 100).toFixed(1)}%` : "—");
const fmtTime = (ms: number) =>
  new Intl.DateTimeFormat("ja-JP", { timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "short" }).format(new Date(ms));
const today = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tokyo" }).format(new Date());

export function OpsDashboard() {
  const [period, setPeriod] = useState<Period>("30");
  const [gran, setGran] = useState<Gran>("day");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [data, setData] = useState<Dashboard | null>(null);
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
      const r = await fetch(`/api/ops/stats?${q}`, { cache: "no-store" });
      if (r.status === 401) return location.reload();
      const j = (await r.json().catch(() => null)) as (Dashboard & { error?: string }) | null;
      if (!r.ok || !j) throw new Error(j?.error ?? "集計を取得できませんでした");
      setData(j);
    } catch (e) {
      setError(e instanceof TypeError ? "集計を取得できませんでした" : (e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (period !== "custom") void load(period, gran, from, to);
    // 指定期間は「表示」ボタンで読み込む
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, gran, load]);

  async function logout() {
    await fetch("/api/ops/logout", { method: "POST" }).catch(() => undefined);
    location.reload();
  }

  return (
    <div className="ops">
      <div className="ops-head">
        <h1>運営ダッシュボード</h1>
        <button type="button" className="secondary" onClick={logout}>
          ログアウト
        </button>
      </div>

      <div className="ops-controls">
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
          className="ops-custom"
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
          {data.period.from} 〜 {data.period.to}（日本時間）・更新 {fmtTime(data.generatedAt)}
          {loading && "・読み込み中"}
          <br />
          計測開始 {data.trackingSince ?? "記録なし"}（それ以前の件数は記録していません）
        </p>
      )}
      {!data && !error && <p className="meta">読み込み中</p>}
      {data && <Body d={data} />}
    </div>
  );
}

function Body({ d }: { d: Dashboard }) {
  const c = d.cards;
  const e = d.events;
  return (
    <>
      <div className="ops-cards">
        <Card label="ページ閲覧（PV）" value={num(c.pv)} note="延べ表示回数。人数ではない" />
        <Card label="作成されたイベント" value={num(c.created)} />
        <Card label="投票した参加者" value={num(c.voters)} note="イベントごとの延べ人数" />
        <Card label="確定されたイベント" value={num(c.confirmed)} />
        <Card label="確定率" value={pct(c.confirmRate.num, c.confirmRate.den)} note={`${num(c.confirmRate.num)} / ${num(c.confirmRate.den)} 件。未確定の最近のイベントを含む`} />
        <Card label="APIエラー率（5xx）" value={pct(c.apiErrorRate.num, c.apiErrorRate.den)} note={`${num(c.apiErrorRate.num)} / ${num(c.apiErrorRate.den)} リクエスト`} />
      </div>

      <section>
        <h2>推移</h2>
        <div className="ops-grid">
          <Series title="ページ閲覧（PV）" keys={d.series.keys} values={d.series.pv} />
          <Series title="作成されたイベント" keys={d.series.keys} values={d.series.created} />
          <Series title="投票した参加者" keys={d.series.keys} values={d.series.voters} />
          <Series title="確定されたイベント" keys={d.series.keys} values={d.series.confirmed} />
        </div>
      </section>

      <section>
        <h2>作成 → 投票 → 確定</h2>
        <p className="hint">期間内に作成され、現在保存されているイベント（保存期間切れ・削除済みを除く）。確定率は現時点の状態</p>
        <Bars
          rows={[
            { label: "作成", count: e.total },
            { label: "投票あり", count: e.voted },
            { label: "確定", count: e.confirmed },
          ]}
          base={e.total}
          unit="件"
        />
      </section>

      <section>
        <h2>イベントの内訳</h2>
        <p className="hint">対象: 上と同じ {num(e.total)} 件（イベント単位）</p>
        <div className="ops-grid">
          <Histogram title="参加者数（回答者）" rows={e.participants} unit="件" />
          <Histogram title="候補数" rows={e.slots} unit="件" />
          <Histogram title={`所要時間（終日 ${num(e.allDay)} 件を除く）`} rows={e.duration} unit="件" />
          <Histogram
            title={`作成から確定まで（中央値 ${e.medianConfirmHours === null ? "—" : `${e.medianConfirmHours}時間`}）`}
            rows={e.timeToConfirm}
            unit="件"
          />
        </div>
        <p className="meta">
          終日イベントの割合 {pct(e.allDay, e.total)}（{num(e.allDay)} / {num(e.total)} 件）・投票ありの割合 {pct(e.voted, e.total)}
        </p>
      </section>

      <section>
        <h2>機能の利用率</h2>
        <ul className="ops-bars">
          {d.features.map((f) => (
            <li key={f.key}>
              <div className="ops-bar-head">
                <span>{f.label}</span>
                <strong>{pct(f.num, f.den)}</strong>
              </div>
              <Meter ratio={f.den > 0 ? f.num / f.den : 0} />
              <div className="hint">
                {f.unit}: {num(f.num)} / {num(f.den)}
              </div>
            </li>
          ))}
        </ul>
        <h3>カレンダー登録ボタンのクリック（提供元別・延べ）</h3>
        <Bars rows={d.calAdd} unit="回" />
      </section>

      <section>
        <h2>端末・流入元</h2>
        <p className="hint">ページの直接読み込み（PV）の区分。流入元は外部から来た場合のみ。ボット等の除外 {num(d.botPv)} 回</p>
        <div className="ops-grid">
          <div>
            <h3>端末</h3>
            <Bars rows={d.devices} unit="回" />
          </div>
          <div>
            <h3>流入元</h3>
            <Bars rows={d.inflow} unit="回" />
          </div>
        </div>
      </section>

      <section>
        <h2>失敗</h2>
        <div className="ops-table">
          <table>
            <thead>
              <tr>
                <th>操作</th>
                <th>リクエスト</th>
                <th>4xx</th>
                <th>5xx</th>
                <th>5xx率</th>
              </tr>
            </thead>
            <tbody>
              {d.failures.map((f) => (
                <tr key={f.label}>
                  <th>{f.label}</th>
                  <td>{num(f.requests)}</td>
                  <td>{num(f.c4xx)}</td>
                  <td>{num(f.c5xx)}</td>
                  <td>{pct(f.c5xx, f.requests)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="hint">
          4xx は入力不備・権限なし・回数制限・確定済みなど。Google連携の失敗（認証エラー・空き状況の取得失敗）{" "}
          {num(d.failures.find((f) => f.googleErrors > 0)?.googleErrors ?? 0)} 回
        </p>
      </section>

      <section>
        <h2>API</h2>
        {d.api.length === 0 ? (
          <p className="meta">記録なし</p>
        ) : (
          <div className="ops-table">
            <table>
              <thead>
                <tr>
                  <th>API</th>
                  <th>リクエスト</th>
                  <th>エラー率</th>
                  <th>平均</th>
                  <th>95%</th>
                </tr>
              </thead>
              <tbody>
                {d.api.map((a) => (
                  <tr key={a.label}>
                    <th>{a.label}</th>
                    <td>{num(a.requests)}</td>
                    <td>{pct(a.c4xx + a.c5xx, a.requests)}</td>
                    <td>{a.avgMs === null ? "—" : `${num(a.avgMs)}ms`}</td>
                    <td>{a.p95Over ? "5000ms超" : a.p95Ms === null ? "—" : `≤${num(a.p95Ms)}ms`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="hint">エラー率は 4xx・5xx の合計 ÷ リクエスト。95% は区間の上限値</p>
      </section>

      <section>
        <h2>アフィリエイト</h2>
        {d.affiliates.length === 0 ? (
          <p className="meta">未設定</p>
        ) : (
          <div className="ops-table">
            <table>
              <thead>
                <tr>
                  <th>枠</th>
                  <th>表示</th>
                  <th>クリック</th>
                  <th>CTR</th>
                </tr>
              </thead>
              <tbody>
                {d.affiliates.map((a) => (
                  <tr key={a.id}>
                    <th>{a.id}</th>
                    <td>{num(a.views)}</td>
                    <td>{num(a.clicks)}</td>
                    <td>{pct(a.clicks, a.views)}</td>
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
    <div className="ops-card">
      <div className="ops-card-label">{label}</div>
      <div className="ops-card-value">{value}</div>
      {note && <div className="hint">{note}</div>}
    </div>
  );
}

function Meter({ ratio }: { ratio: number }) {
  return (
    <div className="ops-meter" aria-hidden="true">
      <span style={{ width: `${Math.min(1, Math.max(0, ratio)) * 100}%` }} />
    </div>
  );
}

// 横棒（件数の比較）。base を渡すと割合も表示する
function Bars({ rows, unit, base }: { rows: { label: string; count: number }[]; unit: string; base?: number }) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  const total = base ?? rows.reduce((a, r) => a + r.count, 0);
  return (
    <ul className="ops-bars">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="ops-bar-head">
            <span>{r.label}</span>
            <span>
              <strong>
                {num(r.count)}
                {unit}
              </strong>{" "}
              <span className="muted">{pct(r.count, total)}</span>
            </span>
          </div>
          <Meter ratio={max > 0 ? r.count / max : 0} />
        </li>
      ))}
    </ul>
  );
}

// 分布（縦棒）。値は各棒の上に表示し、色だけに頼らない
function Histogram({ title, rows, unit }: { title: string; rows: { label: string; count: number }[]; unit: string }) {
  const max = Math.max(0, ...rows.map((r) => r.count));
  return (
    <figure className="ops-figure">
      <figcaption>{title}</figcaption>
      <div className="ops-hist" role="table" aria-label={title}>
        {rows.map((r) => (
          <div key={r.label} className="ops-hist-col" role="row">
            <span className="ops-hist-value" role="cell">
              {num(r.count)}
            </span>
            <span className="ops-hist-track" aria-hidden="true">
              <span className="ops-hist-bar" style={{ height: `${max > 0 ? (r.count / max) * 100 : 0}%` }} title={`${r.label}: ${num(r.count)}${unit}`} />
            </span>
            <span className="ops-hist-label" role="rowheader">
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
    <figure className="ops-figure">
      <figcaption>
        {title}
        <span className="ops-series-value" aria-live="polite">
          {shown}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="ops-series" role="img" aria-label={`${title} ${keys[0]}〜${keys[keys.length - 1]} 合計 ${total}、最大 ${max}`} onPointerLeave={() => setHover(null)}>
        <line x1="0" x2={W} y1={H - 0.5} y2={H - 0.5} className="ops-axis" />
        {values.map((v, i) => {
          const h = max > 0 ? (v / max) * (H - 4) : 0;
          return (
            <g key={keys[i]} onPointerEnter={() => setHover(i)} onPointerDown={() => setHover(i)}>
              <rect x={i * step} y="0" width={step} height={H} fill="transparent" />
              <rect x={i * step + gap / 2} y={H - h} width={bw} height={h} rx={Math.min(2, bw / 2)} className={hover === i ? "ops-bar on" : "ops-bar"} />
            </g>
          );
        })}
      </svg>
      <div className="ops-series-axis" aria-hidden="true">
        <span>{keys[0]}</span>
        <span>最大 {num(max)}</span>
        <span>{keys[keys.length - 1]}</span>
      </div>
      <details className="ops-series-table">
        <summary>表で見る</summary>
        <div className="ops-table">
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

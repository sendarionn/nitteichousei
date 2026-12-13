import "server-only";
import { buildDashboard, type EventFact } from "./dashboard.ts";
import { db } from "./db.ts";
import { drain, restore, type Granularity, type Row } from "./metrics.ts";
import { STATS_RETENTION_DAYS } from "./retention.ts";

// 利用状況のカウンターをDBへまとめて書く（30秒ごと。1回の書き込みは1文）
// 書き込みに失敗した分はメモリに戻し、次回に再試行する。失敗しても本来の処理には影響しない
// 再起動・休止の直前の最大30秒分は失われうる
const FLUSH_MS = 30_000;
const CHUNK = 500;

const g = globalThis as unknown as { __metricsTimer?: ReturnType<typeof setInterval>; __metricsFlushing?: boolean; __metricsPurgedDay?: string };

export async function flushMetrics(): Promise<void> {
  if (g.__metricsFlushing) return;
  const rows = drain();
  if (rows.length === 0) return;
  g.__metricsFlushing = true;
  let written = 0;
  try {
    const d = await db();
    for (let i = 0; i < rows.length; i += CHUNK) {
      const part = rows.slice(i, i + CHUNK);
      const params: unknown[] = [];
      const values = part.map((r) => {
        params.push(r.day, r.metric, r.dim, r.value);
        const n = params.length;
        return `($${n - 3}::date, $${n - 2}, $${n - 1}, $${n})`;
      });
      await d.query(
        `insert into stats_daily (day, metric, dim, value) values ${values.join(", ")}
         on conflict (day, metric, dim) do update set value = stats_daily.value + excluded.value`,
        params,
      );
      written = i + part.length;
    }
    await purgeStats();
  } catch (e) {
    restore(rows.slice(written));
    // 例外メッセージは出さず、種類だけを記録する
    const name = (e as { name?: unknown })?.name;
    console.error(`[metrics] flush failed: ${typeof name === "string" && /^[A-Za-z]{1,40}$/.test(name) ? name : "Error"}`);
  } finally {
    g.__metricsFlushing = false;
  }
}

// 保存期間を過ぎた日別カウンターと、期限切れのログインセッションを削除する（1日1回）
async function purgeStats() {
  const today = new Date().toISOString().slice(0, 10);
  if (g.__metricsPurgedDay === today) return;
  g.__metricsPurgedDay = today;
  const d = await db();
  await d.query(`delete from stats_daily where day < current_date - $1::int`, [STATS_RETENTION_DAYS]);
  await d.query(`delete from ops_sessions where expires_at < now()`);
}

// 定期書き込みを始める（ページ・APIの処理から呼ぶ。何度呼んでもよい）
export function ensureMetricsFlush() {
  if (g.__metricsTimer) return;
  g.__metricsTimer = setInterval(() => void flushMetrics(), FLUSH_MS);
  g.__metricsTimer.unref?.();
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
export function isDay(v: unknown): v is string {
  return typeof v === "string" && DAY_RE.test(v) && !Number.isNaN(new Date(`${v}T00:00:00Z`).getTime());
}

// 日本時間の日付の範囲 [from, to] を、イベントの作成日時の範囲に変換する
const jstStart = (day: string) => new Date(`${day}T00:00:00+09:00`).toISOString();
const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

// 全期間の開始日: カウンターの記録開始日と、保存中で最も古いイベントの作成日のうち早い方
export async function earliestDay(): Promise<string | null> {
  const d = await db();
  const [r] = await d.query<{ s: string | null; e: string | null }>(
    `select (select to_char(min(day), 'YYYY-MM-DD') from stats_daily) as s,
            (select to_char(min(created_at) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') from events) as e`,
  );
  const c = [r?.s, r?.e].filter((v): v is string => !!v).sort();
  return c[0] ?? null;
}

export async function getDashboard(from: string, to: string, gran: Granularity) {
  await flushMetrics();
  const d = await db();
  const rows = (
    await d.query<{ day: string; metric: string; dim: string; value: number }>(
      `select to_char(day, 'YYYY-MM-DD') as day, metric, dim, value::float8 as value
       from stats_daily where day >= $1::date and day <= $2::date`,
      [from, to],
    )
  ).map((r) => ({ ...r, value: Number(r.value) })) as Row[];
  const [since] = await d.query<{ s: string | null }>(`select to_char(min(day), 'YYYY-MM-DD') as s from stats_daily`);
  // イベントは集計値に必要な列だけを取得する（名前・候補日時・参加者名は取得しない）
  const events = (
    await d.query<{
      duration_minutes: number;
      all_day: boolean;
      status: string;
      created: number;
      confirmed: number | null;
      slots: number;
      voters: number;
    }>(
      `select e.duration_minutes, e.all_day, e.status,
              extract(epoch from e.created_at)::float8 * 1000 as created,
              extract(epoch from e.confirmed_at)::float8 * 1000 as confirmed,
              (select count(*) from slots s where s.event_id = e.id)::int as slots,
              (select count(distinct a.participant_id) from answers a join participants p on p.id = a.participant_id
                where p.event_id = e.id)::int as voters
       from events e where e.created_at >= $1 and e.created_at < $2`,
      [jstStart(from), jstStart(nextDay(to))],
    )
  ).map(
    (r): EventFact => ({
      durationMinutes: Number(r.duration_minutes),
      allDay: Boolean(r.all_day),
      confirmed: r.status === "confirmed",
      createdAt: Number(r.created),
      confirmedAt: r.confirmed === null ? null : Number(r.confirmed),
      slots: Number(r.slots),
      voters: Number(r.voters),
    }),
  );
  return buildDashboard({ from, to, gran, rows, events, trackingSince: since?.s ?? null, generatedAt: Date.now() });
}

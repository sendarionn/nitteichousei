import "server-only";
import { db } from "./db.ts";
import { drain, jstDay, PUBLIC_METRICS, restore, type Granularity, type Row } from "./metrics.ts";
import { aggregateEventDays, buildPublicStats, type EventDay, type EventFact } from "./public-stats.ts";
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

// 保存期間を過ぎた日別カウンターとイベント統計を削除する（1日1回）
async function purgeStats() {
  const today = new Date().toISOString().slice(0, 10);
  if (g.__metricsPurgedDay === today) return;
  g.__metricsPurgedDay = today;
  const d = await db();
  await d.query(`delete from stats_daily where day < current_date - $1::int`, [STATS_RETENTION_DAYS]);
  await d.query(`delete from stats_events where created_day < current_date - $1::int`, [STATS_RETENTION_DAYS]);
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

// --- 公開統計 ---
// 公開指標だけを10分ごとにまとめて読み込み、メモリに保持する。閲覧のたびにDBで集計しない
// 期限切れ後の最初の閲覧では古いデータを返しつつ、裏で1回だけ読み込み直す（同時の読み込みは1つにまとめる）
const DATASET_TTL_MS = 10 * 60_000;
const RESULT_CACHE_MAX = 64;

type Dataset = {
  at: number;
  rows: Row[];
  eventDays: EventDay[];
  trackingSince: string | null;
  eventsSince: string | null;
};
const s = globalThis as unknown as {
  __statsData?: Dataset;
  __statsLoading?: Promise<Dataset>;
  __statsResults?: Map<string, ReturnType<typeof buildPublicStats>>;
};

// 公開する期間の最も古い日（統計の保存期間内）
export function oldestPublicDay(now = Date.now()): string {
  return jstDay(now - (STATS_RETENTION_DAYS - 1) * 86400_000);
}

async function loadDataset(): Promise<Dataset> {
  await flushMetrics();
  const d = await db();
  const since = oldestPublicDay();
  const metrics = Object.keys(PUBLIC_METRICS);
  const rows = (
    await d.query<{ day: string; metric: string; dim: string; value: number }>(
      `select to_char(day, 'YYYY-MM-DD') as day, metric, dim, value::float8 as value
       from stats_daily where day >= $1::date and metric = any($2::text[])`,
      [since, metrics],
    )
  )
    .map((r) => ({ day: r.day, metric: r.metric, dim: r.dim, value: Number(r.value) }))
    // 公開しない区分（内部運用指標・旧仕様の区分）は読み込んだ時点で捨てる
    .filter((r) => (PUBLIC_METRICS[r.metric as keyof typeof PUBLIC_METRICS] ?? []).includes(r.dim));
  const facts = (
    await d.query<{
      day: string;
      duration_minutes: number;
      all_day: boolean;
      slots: number;
      voters: number;
      confirmed: boolean;
      confirm_minutes: number | null;
    }>(
      `select to_char(created_day, 'YYYY-MM-DD') as day, duration_minutes, all_day, slots, voters, confirmed, confirm_minutes
       from stats_events where created_day >= $1::date`,
      [since],
    )
  ).map(
    (r): EventFact => ({
      day: r.day,
      durationMinutes: Number(r.duration_minutes),
      allDay: Boolean(r.all_day),
      slots: Number(r.slots),
      voters: Number(r.voters),
      confirmed: Boolean(r.confirmed),
      confirmMinutes: r.confirm_minutes === null ? null : Number(r.confirm_minutes),
    }),
  );
  const [first] = await d.query<{ s: string | null }>(`select to_char(min(day), 'YYYY-MM-DD') as s from stats_daily`);
  const eventDays = aggregateEventDays(facts);
  return {
    at: Date.now(),
    rows,
    eventDays,
    trackingSince: first?.s ?? null,
    eventsSince: eventDays[0]?.day ?? null,
  };
}

async function dataset(): Promise<Dataset> {
  const cur = s.__statsData;
  if (cur && Date.now() - cur.at < DATASET_TTL_MS) return cur;
  if (!s.__statsLoading) {
    s.__statsLoading = loadDataset()
      .then((x) => {
        s.__statsData = x;
        s.__statsResults = new Map();
        return x;
      })
      .finally(() => (s.__statsLoading = undefined));
  }
  if (cur) {
    s.__statsLoading.catch(() => undefined);
    return cur;
  }
  return s.__statsLoading;
}

// 全期間の開始日（記録のある最も古い日。保存期間内）
export async function publicEarliestDay(): Promise<string | null> {
  const d = await dataset();
  const c = [d.rows.reduce<string | null>((a, r) => (a === null || r.day < a ? r.day : a), null), d.eventsSince].filter(
    (v): v is string => !!v,
  );
  return c.sort()[0] ?? null;
}

export async function getPublicStats(from: string, to: string, gran: Granularity) {
  const d = await dataset();
  const key = `${d.at}|${from}|${to}|${gran}`;
  s.__statsResults ??= new Map();
  const hit = s.__statsResults.get(key);
  if (hit) return hit;
  const result = buildPublicStats({
    from,
    to,
    gran,
    rows: d.rows.filter((r) => r.day >= from && r.day <= to),
    eventDays: d.eventDays.filter((e) => e.day >= from && e.day <= to),
    trackingSince: d.trackingSince,
    eventsSince: d.eventsSince,
    generatedAt: d.at,
  });
  if (s.__statsResults.size >= RESULT_CACHE_MAX) s.__statsResults.delete(s.__statsResults.keys().next().value!);
  s.__statsResults.set(key, result);
  return result;
}

// 運営者用ダッシュボードの集計結果を組み立てる（DBの取得結果から作る純粋な関数）
// 指標ごとに、元データ（日別カウンター / 保存中のイベント）と単位・分子・分母を明示する
import {
  AFFILIATE_IDS,
  API_LABELS,
  CAL_PROVIDERS,
  DEVICES,
  histogram,
  INFLOWS,
  median,
  percentileFromBuckets,
  periodKey,
  periodKeys,
  type Granularity,
  type Row,
} from "./metrics.ts";

// 期間内に作成され、集計時点で保存されているイベント（保存期間切れ・削除済みは含まない）
export type EventFact = {
  durationMinutes: number;
  allDay: boolean;
  confirmed: boolean;
  createdAt: number;
  confirmedAt: number | null;
  slots: number;
  voters: number; // 1件以上回答した参加者数
};

export type Ratio = { num: number; den: number };
export type Feature = { key: string; label: string; num: number; den: number; unit: string };
export type Count = { label: string; count: number };

const sum = (rows: Row[], metric: string, dim?: string | ((d: string) => boolean)) =>
  rows
    .filter((r) => r.metric === metric && (dim === undefined || (typeof dim === "string" ? r.dim === dim : dim(r.dim))))
    .reduce((a, r) => a + r.value, 0);

const PARTICIPANT_BINS = [
  { max: 0, label: "0人" },
  { max: 1, label: "1人" },
  { max: 2, label: "2人" },
  { max: 4, label: "3〜4人" },
  { max: 9, label: "5〜9人" },
  { max: 19, label: "10〜19人" },
  { max: Infinity, label: "20人以上" },
];
const SLOT_BINS = [
  { max: 1, label: "1件" },
  { max: 3, label: "2〜3件" },
  { max: 5, label: "4〜5件" },
  { max: 10, label: "6〜10件" },
  { max: 20, label: "11〜20件" },
  { max: Infinity, label: "21件以上" },
];
const DURATION_BINS = [
  { max: 30, label: "30分以下" },
  { max: 60, label: "31〜60分" },
  { max: 90, label: "61〜90分" },
  { max: 120, label: "91〜120分" },
  { max: 180, label: "2〜3時間" },
  { max: 240, label: "3〜4時間" },
  { max: Infinity, label: "4時間超" },
];
const H = 3600_000;
const CONFIRM_BINS = [
  { max: H, label: "1時間以内" },
  { max: 6 * H, label: "1〜6時間" },
  { max: 24 * H, label: "6〜24時間" },
  { max: 72 * H, label: "1〜3日" },
  { max: 168 * H, label: "3〜7日" },
  { max: Infinity, label: "7日超" },
];

const DEVICE_LABELS: Record<string, string> = { pc: "PC", mobile: "スマートフォン", tablet: "タブレット", other: "その他・不明" };
const INFLOW_LABELS: Record<string, string> = { search: "検索", sns: "SNS", external: "外部サイト", direct: "直接・参照元なし", unknown: "不明" };
const CAL_LABELS: Record<string, string> = { google: "Google", apple: "Apple", outlook: "Outlook.com", m365: "Microsoft 365", ics: "ICS" };
const API_NAMES: Record<string, string> = {
  "events.create": "イベント作成",
  "events.get": "イベント取得",
  "events.ics": "ICS取得",
  "responses.create": "参加登録・投票",
  "responses.get": "自分の回答の取得",
  "responses.update": "回答の更新",
  "responses.delete": "回答の削除",
  "admin.get": "管理ページ取得",
  "admin.confirm": "日程確定",
  "admin.delete": "イベント削除",
  "google.auth": "Google認証開始",
  "google.callback": "Google認証の戻り",
  "google.disconnect": "Google連携解除",
  "google.freebusy": "Google空き状況取得",
};
// 失敗数を表示する主要な操作
const KEY_OPERATIONS = [
  { label: "イベント作成", apis: ["events.create"] },
  { label: "投票（登録・更新）", apis: ["responses.create", "responses.update"] },
  { label: "カレンダー連携", apis: ["google.auth", "google.callback", "google.freebusy"] },
  { label: "日程確定", apis: ["admin.confirm"] },
];

export function buildDashboard(input: {
  from: string;
  to: string;
  gran: Granularity;
  rows: Row[]; // 期間内の日別カウンター
  events: EventFact[];
  trackingSince: string | null; // カウンターの記録開始日（なければ null）
  generatedAt: number;
}) {
  const { from, to, gran, rows, events } = input;

  // 時系列（カウンター）
  const keys = periodKeys(from, to, gran);
  const series = (metric: string, dim?: string) => {
    const m = new Map(keys.map((k) => [k, 0]));
    for (const r of rows) if (r.metric === metric && (dim === undefined || r.dim === dim)) m.set(periodKey(r.day, gran), (m.get(periodKey(r.day, gran)) ?? 0) + r.value);
    return keys.map((k) => m.get(k) ?? 0);
  };

  // 保存中のイベント（期間内に作成）
  const voted = events.filter((e) => e.voters > 0).length;
  const confirmed = events.filter((e) => e.confirmed);
  const confirmDurations = confirmed.filter((e) => e.confirmedAt !== null).map((e) => Math.max(0, e.confirmedAt! - e.createdAt));
  const medianConfirm = median(confirmDurations);
  const timed = events.filter((e) => !e.allDay);

  const pvCalendarPages = sum(rows, "pv", (d) => ["landing", "new", "vote", "admin"].includes(d));
  const apiTotal = sum(rows, "api");
  const api5xx = sum(rows, "api", (d) => d.endsWith(".5xx"));

  const features: Feature[] = [
    {
      key: "google_success",
      label: "Googleカレンダー連携の成功率",
      num: sum(rows, "google", "auth_success"),
      den: sum(rows, "google", "auth_start"),
      unit: "連携成功 ÷ 認証の開始",
    },
    {
      key: "google_use",
      label: "Googleカレンダー連携の利用率",
      num: sum(rows, "google", "auth_success"),
      den: pvCalendarPages,
      unit: "連携成功 ÷ 作成・投票・管理ページの閲覧（PV）",
    },
    {
      key: "drag_create",
      label: "候補のドラッグ生成",
      num: sum(rows, "event", "created_drag"),
      den: sum(rows, "event", "created"),
      unit: "ドラッグで候補を作ったイベント ÷ 作成されたイベント",
    },
    {
      key: "drag_vote",
      label: "ドラッグによる一括投票",
      num: sum(rows, "vote", "drag"),
      den: sum(rows, "vote", "answered"),
      unit: "ドラッグで投票した参加者 ÷ 回答した参加者（延べ）",
    },
    {
      key: "table",
      label: "一覧表への切り替え",
      num: sum(rows, "ui"),
      den: sum(rows, "pv", (d) => d === "vote" || d === "admin"),
      unit: "切り替えたページ表示 ÷ 投票・管理ページの閲覧（PV）",
    },
    {
      key: "cal_add",
      label: "確定後のカレンダー登録",
      num: sum(rows, "cal_add", (d) => d.startsWith("vote.")),
      den: sum(rows, "view", "vote_confirmed"),
      unit: "投票ページでのクリック ÷ 確定後の投票ページの閲覧（1閲覧で複数回押すと100%を超える）",
    },
  ];

  const api = API_LABELS.map((l) => {
    const buckets: Record<string, number> = {};
    for (const r of rows) if (r.metric === "api_ms" && r.dim.startsWith(`${l}.`)) buckets[r.dim.slice(l.length + 1)] = (buckets[r.dim.slice(l.length + 1)] ?? 0) + r.value;
    const requests = sum(rows, "api", (d) => d.startsWith(`${l}.`));
    const msSum = sum(rows, "api_ms_sum", l);
    const p95 = percentileFromBuckets(buckets, 0.95);
    return {
      label: API_NAMES[l],
      requests,
      c4xx: sum(rows, "api", `${l}.4xx`),
      c5xx: sum(rows, "api", `${l}.5xx`),
      avgMs: requests > 0 ? Math.round(msSum / requests) : null,
      // 区間の上限値（ms）。最大区間を超える場合は p95Over（JSON で Infinity を扱えないため分ける）
      p95Ms: p95 === null || p95 === Infinity ? null : p95,
      p95Over: p95 === Infinity,
    };
  }).filter((a) => a.requests > 0);

  return {
    period: { from, to, gran },
    generatedAt: input.generatedAt,
    trackingSince: input.trackingSince,
    cards: {
      pv: sum(rows, "pv"),
      created: sum(rows, "event", "created"),
      voters: sum(rows, "vote", "answered"),
      confirmed: sum(rows, "event", "confirmed"),
      confirmRate: { num: confirmed.length, den: events.length } satisfies Ratio,
      apiErrorRate: { num: api5xx, den: apiTotal } satisfies Ratio,
    },
    series: {
      keys,
      pv: series("pv"),
      created: series("event", "created"),
      voters: series("vote", "answered"),
      confirmed: series("event", "confirmed"),
    },
    events: {
      total: events.length,
      voted,
      confirmed: confirmed.length,
      allDay: events.length - timed.length,
      participants: histogram(events.map((e) => e.voters), PARTICIPANT_BINS),
      slots: histogram(events.map((e) => e.slots), SLOT_BINS),
      duration: histogram(timed.map((e) => e.durationMinutes), DURATION_BINS),
      timeToConfirm: histogram(confirmDurations, CONFIRM_BINS),
      medianConfirmHours: medianConfirm === null ? null : Math.round((medianConfirm / H) * 10) / 10,
    },
    features,
    calAdd: CAL_PROVIDERS.map((p) => ({ label: CAL_LABELS[p], count: sum(rows, "cal_add", (d) => d.endsWith(`.${p}`)) })),
    devices: DEVICES.map((d) => ({ label: DEVICE_LABELS[d], count: sum(rows, "device", d) })),
    inflow: INFLOWS.map((d) => ({ label: INFLOW_LABELS[d], count: sum(rows, "inflow", d) })),
    botPv: sum(rows, "pv_bot"),
    api,
    failures: KEY_OPERATIONS.map((o) => ({
      label: o.label,
      requests: o.apis.reduce((a, l) => a + sum(rows, "api", (d) => d.startsWith(`${l}.`)), 0),
      c4xx: o.apis.reduce((a, l) => a + sum(rows, "api", `${l}.4xx`), 0),
      c5xx: o.apis.reduce((a, l) => a + sum(rows, "api", `${l}.5xx`), 0),
      googleErrors: o.label === "カレンダー連携" ? sum(rows, "google", (d) => d === "auth_error" || d === "freebusy_error") : 0,
    })),
    affiliates: AFFILIATE_IDS.map((id) => ({
      id,
      views: sum(rows, "affiliate_view", id),
      clicks: sum(rows, "affiliate_click", id),
    })),
  };
}

export type Dashboard = ReturnType<typeof buildDashboard>;

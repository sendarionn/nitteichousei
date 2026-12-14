// 公開統計（/stats）の集計結果を組み立てる（DBから読み込んだ集計データから作る純粋な関数）
// - 内部運用指標（APIのエラー・処理時間、Google連携の失敗、ボットの閲覧）は入力にも出力にも含めない
// - 内訳・率は母集団が MIN_GROUP 未満なら値を出さない（status: "few"）。0件は status: "none" で区別する
// - 内訳の各区分が 1〜(MIN_GROUP-1) 件なら件数を出さない（count: null）。合計からの逆算を防ぐため、1区分だけなら次に少ない区分も伏せる
import {
  AFFILIATE_IDS,
  CAL_PROVIDERS,
  DEVICES,
  INFLOWS,
  periodKey,
  periodKeys,
  type Granularity,
  type Row,
} from "./metrics.ts";

export const MIN_GROUP = 10;

// 1イベントの匿名の統計（stats_events の1行）
export type EventFact = {
  day: string; // 作成日（日本時間）
  durationMinutes: number;
  allDay: boolean;
  slots: number;
  voters: number; // 1件以上回答した参加者数
  confirmed: boolean;
  confirmMinutes: number | null; // 作成から確定までの分数
};

type Bin = { max: number; label: string };
const PARTICIPANT_BINS: Bin[] = [
  { max: 0, label: "0人" },
  { max: 1, label: "1人" },
  { max: 2, label: "2人" },
  { max: 4, label: "3〜4人" },
  { max: 9, label: "5〜9人" },
  { max: 19, label: "10〜19人" },
  { max: Infinity, label: "20人以上" },
];
const SLOT_BINS: Bin[] = [
  { max: 1, label: "1件" },
  { max: 3, label: "2〜3件" },
  { max: 5, label: "4〜5件" },
  { max: 10, label: "6〜10件" },
  { max: 20, label: "11〜20件" },
  { max: Infinity, label: "21件以上" },
];
const DURATION_BINS: Bin[] = [
  { max: 30, label: "30分以下" },
  { max: 60, label: "31〜60分" },
  { max: 90, label: "61〜90分" },
  { max: 120, label: "91〜120分" },
  { max: 180, label: "2〜3時間" },
  { max: 240, label: "3〜4時間" },
  { max: Infinity, label: "4時間超" },
];
const H = 60;
const CONFIRM_BINS: Bin[] = [
  { max: H, label: "1時間以内" },
  { max: 6 * H, label: "1〜6時間" },
  { max: 24 * H, label: "6〜24時間" },
  { max: 72 * H, label: "1〜3日" },
  { max: 168 * H, label: "3〜7日" },
  { max: Infinity, label: "7日超" },
];
const binOf = (bins: Bin[], v: number) => {
  const i = bins.findIndex((b) => v <= b.max);
  return i === -1 ? bins.length - 1 : i;
};

// 作成日ごとの集計（公開用データとしてメモリに保持する形。個々のイベントの行は保持しない）
export type EventDay = {
  day: string;
  total: number;
  voted: number;
  confirmed: number;
  allDay: number;
  participants: number[];
  slots: number[];
  duration: number[]; // 終日を除く
  confirm: number[]; // 確定済みのみ
};

export function aggregateEventDays(facts: EventFact[]): EventDay[] {
  const m = new Map<string, EventDay>();
  for (const f of facts) {
    let d = m.get(f.day);
    if (!d) {
      d = {
        day: f.day,
        total: 0,
        voted: 0,
        confirmed: 0,
        allDay: 0,
        participants: PARTICIPANT_BINS.map(() => 0),
        slots: SLOT_BINS.map(() => 0),
        duration: DURATION_BINS.map(() => 0),
        confirm: CONFIRM_BINS.map(() => 0),
      };
      m.set(f.day, d);
    }
    d.total++;
    if (f.voters > 0) d.voted++;
    if (f.allDay) d.allDay++;
    else d.duration[binOf(DURATION_BINS, f.durationMinutes)]++;
    d.participants[binOf(PARTICIPANT_BINS, f.voters)]++;
    d.slots[binOf(SLOT_BINS, f.slots)]++;
    if (f.confirmed) {
      d.confirmed++;
      if (f.confirmMinutes !== null) d.confirm[binOf(CONFIRM_BINS, f.confirmMinutes)]++;
    }
  }
  return [...m.values()].sort((a, b) => (a.day < b.day ? -1 : 1));
}

export type Status = "none" | "few" | "ok";
export type Cell = { label: string; count: number | null }; // null: 1〜9件のため非表示
export type Breakdown = { status: Status; total?: number; items?: Cell[] };
export type Rate = { status: Status; num?: number; den?: number; rate?: number };

export function rate(num: number, den: number): Rate {
  if (den <= 0) return { status: "none" };
  if (den < MIN_GROUP) return { status: "few" };
  // 集計期間の境界や重複送信で分子が分母を超えても、100%を上限にする
  const n = Math.min(Math.max(0, num), den);
  return { status: "ok", num: n, den, rate: n / den };
}

export function breakdown(items: { label: string; count: number }[]): Breakdown {
  const total = items.reduce((a, c) => a + c.count, 0);
  if (total === 0) return { status: "none" };
  if (total < MIN_GROUP) return { status: "few" };
  const small = (c: number) => c > 0 && c < MIN_GROUP;
  const hidden = new Set(items.flatMap((c, i) => (small(c.count) ? [i] : [])));
  if (hidden.size === 1) {
    // 合計と他の区分から伏せた件数を逆算できないよう、次に少ない区分も伏せる
    let j = -1;
    items.forEach((c, i) => {
      if (!hidden.has(i) && c.count > 0 && (j === -1 || c.count < items[j].count)) j = i;
    });
    if (j !== -1) hidden.add(j);
  }
  return { status: "ok", total, items: items.map((c, i) => ({ label: c.label, count: hidden.has(i) ? null : c.count })) };
}

const DEVICE_LABELS: Record<string, string> = { pc: "PC", mobile: "スマートフォン", tablet: "タブレット", other: "その他・不明" };
const INFLOW_LABELS: Record<string, string> = { search: "検索", sns: "SNS", external: "外部サイト", direct: "直接・参照元なし", unknown: "不明" };
const CAL_LABELS: Record<string, string> = { google: "Google", apple: "Apple", outlook: "Outlook.com", m365: "Microsoft 365", ics: "ICS" };

export function buildPublicStats(input: {
  from: string;
  to: string;
  gran: Granularity;
  rows: Row[]; // 期間内の日別カウンター（公開指標のみ）
  eventDays: EventDay[]; // 期間内に作成されたイベントの日別集計
  trackingSince: string | null; // カウンターの記録開始日
  eventsSince: string | null; // イベント統計の記録開始日
  generatedAt: number;
}) {
  const { from, to, gran, rows, eventDays } = input;
  const sum = (metric: string, dim?: string | ((d: string) => boolean)) =>
    rows
      .filter((r) => r.metric === metric && (dim === undefined || (typeof dim === "string" ? r.dim === dim : dim(r.dim))))
      .reduce((a, r) => a + r.value, 0);

  const keys = periodKeys(from, to, gran);
  const series = (metric: string, dim?: string) => {
    const m = new Map(keys.map((k) => [k, 0]));
    for (const r of rows) {
      if (r.metric !== metric || (dim !== undefined && r.dim !== dim)) continue;
      const k = periodKey(r.day, gran);
      m.set(k, (m.get(k) ?? 0) + r.value);
    }
    return keys.map((k) => m.get(k) ?? 0);
  };

  // イベント統計（作成日が期間内のイベント。削除・保存期間切れの後も含む）
  const ev = { total: 0, voted: 0, confirmed: 0, allDay: 0 };
  const bins = {
    participants: PARTICIPANT_BINS.map(() => 0),
    slots: SLOT_BINS.map(() => 0),
    duration: DURATION_BINS.map(() => 0),
    confirm: CONFIRM_BINS.map(() => 0),
  };
  // 確定操作の延べ回数ではなく、作成期間別に現在確定中のイベントを一度だけ集計。
  const confirmedByPeriod = new Map<string, number>();
  for (const d of eventDays) {
    const period = periodKey(d.day, gran);
    confirmedByPeriod.set(period, (confirmedByPeriod.get(period) ?? 0) + d.confirmed);
    ev.total += d.total;
    ev.voted += d.voted;
    ev.confirmed += d.confirmed;
    ev.allDay += d.allDay;
    for (const k of Object.keys(bins) as (keyof typeof bins)[]) d[k].forEach((v, i) => (bins[k][i] += v));
  }
  const dist = (b: Bin[], counts: number[]) => breakdown(b.map((x, i) => ({ label: x.label, count: counts[i] })));
  const funnel: Breakdown =
    ev.total === 0
      ? { status: "none" }
      : ev.total < MIN_GROUP
        ? { status: "few" }
        : {
            status: "ok",
            total: ev.total,
            items: [
              { label: "作成", count: ev.total },
              { label: "投票あり", count: ev.voted },
              { label: "確定", count: ev.confirmed },
            ],
          };

  const features = [
    {
      key: "google_connected",
      label: "Googleカレンダー連携中の表示",
      unit: "連携済みで表示されたカレンダー ÷ 連携できるカレンダーの表示（作成・日程調整ページ）",
      rate: rate(sum("google_view", "connected"), sum("google_view")),
    },
    {
      key: "google_success",
      label: "Googleカレンダー連携の成功率",
      unit: "連携の完了 ÷ 連携の開始",
      rate: rate(sum("google", "auth_success"), sum("google", "auth_start")),
    },
    {
      key: "drag_create",
      label: "候補のドラッグ生成",
      unit: "ドラッグで候補を追加して作成したイベント ÷ 作成されたイベント",
      rate: rate(sum("event", "created_drag"), sum("event", "created")),
    },
    {
      key: "drag_vote",
      label: "ドラッグによる一括投票",
      unit: "初回の回答にドラッグ選択を使った参加者 ÷ 初めて回答した参加者",
      rate: rate(sum("vote", "first_drag"), sum("vote", "answered")),
    },
    {
      key: "table",
      label: "一覧表への切り替え",
      unit: "一覧表に切り替えた表示 ÷ 切り替えボタンのある画面の表示（日程調整ページ）",
      rate: rate(sum("ui", (d) => d.startsWith("switch.")), sum("ui", (d) => d.startsWith("shown."))),
    },
    {
      key: "cal_add",
      label: "確定後のカレンダー登録",
      unit: "登録ボタンを1回以上押した表示 ÷ 登録ボタンの表示（確定後の日程調整ページ）",
      rate: rate(sum("cal_used"), sum("cal_view")),
    },
  ];

  return {
    period: { from, to, gran },
    generatedAt: input.generatedAt,
    trackingSince: input.trackingSince,
    eventsSince: input.eventsSince,
    minGroup: MIN_GROUP,
    cards: {
      pv: sum("pv"),
      created: sum("event", "created"),
      voters: sum("vote", "answered"),
      confirmed: ev.confirmed,
    },
    series: {
      keys,
      pv: series("pv"),
      created: series("event", "created"),
      voters: series("vote", "answered"),
      confirmed: keys.map((key) => confirmedByPeriod.get(key) ?? 0),
    },
    events: {
      confirmRate: rate(ev.confirmed, ev.total),
      votedRate: rate(ev.voted, ev.total),
      allDayRate: rate(ev.allDay, ev.total),
      funnel,
      participants: dist(PARTICIPANT_BINS, bins.participants),
      slots: dist(SLOT_BINS, bins.slots),
      duration: dist(DURATION_BINS, bins.duration),
      timeToConfirm: dist(CONFIRM_BINS, bins.confirm),
    },
    features,
    calClicks: breakdown(CAL_PROVIDERS.map((p) => ({ label: CAL_LABELS[p], count: sum("cal_add", (d) => d.endsWith(`.${p}`)) }))),
    devices: breakdown(DEVICES.map((d) => ({ label: DEVICE_LABELS[d], count: sum("device", d) }))),
    inflow: breakdown(INFLOWS.map((d) => ({ label: INFLOW_LABELS[d], count: sum("inflow", d) }))),
    affiliates: AFFILIATE_IDS.map((id) => {
      const views = sum("affiliate_view", id);
      const clicks = sum("affiliate_click", id);
      return { id, views, clicks, ctr: rate(clicks, views) };
    }),
  };
}

export type PublicStats = ReturnType<typeof buildPublicStats>;

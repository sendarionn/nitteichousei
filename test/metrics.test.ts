import assert from "node:assert/strict";
import { test } from "node:test";
import { buildDashboard, type EventFact } from "../lib/dashboard.ts";
import {
  deviceClass,
  drain,
  histogram,
  inflowClass,
  isBot,
  isValidMetric,
  jstDay,
  latencyBucket,
  median,
  pageKind,
  percentileFromBuckets,
  periodKey,
  periodKeys,
  recordApi,
  restore,
  track,
  type Row,
} from "../lib/metrics.ts";
import { parseMeta } from "../lib/validate.ts";

const UA_PC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const UA_ANDROID = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36";
const UA_IPAD = "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

test("ページの区分: パスの値（イベントID等）は区分にしか使わない", () => {
  assert.equal(pageKind("/"), "landing");
  assert.equal(pageKind("/new"), "new");
  assert.equal(pageKind("/e/AbCdEf123456"), "vote");
  assert.equal(pageKind("/admin"), "admin");
  assert.equal(pageKind("/privacy"), "privacy");
  assert.equal(pageKind("/e/short"), "other");
  assert.equal(pageKind("/ops"), "other");
});

test("端末区分: PC / スマートフォン / タブレット / その他", () => {
  assert.equal(deviceClass(UA_PC), "pc");
  assert.equal(deviceClass(UA_IPHONE), "mobile");
  assert.equal(deviceClass(UA_ANDROID), "mobile");
  assert.equal(deviceClass(UA_IPAD), "tablet");
  assert.equal(deviceClass(null), "other");
  assert.equal(deviceClass("SomethingElse/1.0"), "other");
});

test("ボット判定: クローラー・UAなしは除外", () => {
  assert.equal(isBot(UA_PC), false);
  assert.equal(isBot(UA_IPHONE), false);
  assert.equal(isBot("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), true);
  assert.equal(isBot("curl/8.7.1"), true);
  assert.equal(isBot(null), true);
  assert.equal(isBot(""), true);
});

test("流入区分: ホスト名だけで判定し、自サイト内の移動は数えない", () => {
  const own = "example.app";
  assert.equal(inflowClass(null, own), "direct");
  assert.equal(inflowClass("https://www.google.co.jp/", own), "search");
  assert.equal(inflowClass("https://search.yahoo.co.jp/search?p=x", own), "search");
  assert.equal(inflowClass("https://t.co/abc", own), "sns");
  assert.equal(inflowClass("https://x.com/someone/status/1", own), "sns");
  assert.equal(inflowClass("https://blog.example.com/post?id=1", own), "external");
  assert.equal(inflowClass("https://example.app/e/AbCdEf123456", own), null);
  assert.equal(inflowClass("not a url", own), "unknown");
  // 似たホスト名を検索エンジンと誤判定しない
  assert.equal(inflowClass("https://notgoogle.example/", own), "external");
});

test("指標・区分は固定値のみ受け付ける", () => {
  assert.equal(isValidMetric("ui", "table.vote"), true);
  assert.equal(isValidMetric("cal_add", "vote.google"), true);
  assert.equal(isValidMetric("cal_add", "vote.https://evil"), false);
  assert.equal(isValidMetric("ui", "AbCdEf123456"), false);
  assert.equal(isValidMetric("constructor", ""), false);
  assert.equal(isValidMetric("__proto__", ""), false);
  assert.equal(isValidMetric("affiliate_click", "x"), false); // 未設定
});

test("カウンター: 同じ日・区分はまとめ、不正値は無視し、書き込み失敗分を戻せる", () => {
  drain();
  const t = Date.UTC(2026, 11, 13, 16, 0); // 日本時間 12/14 01:00
  track("event", "created", 1, t);
  track("event", "created", 1, t);
  track("event", "bogus" as never, 1, t);
  track("event", "created", -1, t);
  track("event", "created", Number.NaN, t);
  const rows = drain();
  assert.deepEqual(rows, [{ day: "2026-12-14", metric: "event", dim: "created", value: 2 }]);
  assert.deepEqual(drain(), []);
  restore(rows);
  track("event", "created", 1, t);
  assert.deepEqual(drain(), [{ day: "2026-12-14", metric: "event", dim: "created", value: 3 }]);
});

test("APIの記録: 状態区分・処理時間の区間・合計", () => {
  drain();
  recordApi("events.create", 201, 42);
  recordApi("events.create", 500, 7000);
  const rows = drain().map((r) => `${r.metric}|${r.dim}|${r.value}`).sort();
  assert.deepEqual(rows, [
    "api_ms_sum|events.create|7042",
    "api_ms|events.create.50|1",
    "api_ms|events.create.inf|1",
    "api|events.create.2xx|1",
    "api|events.create.5xx|1",
  ]);
  assert.equal(latencyBucket(50), "50");
  assert.equal(latencyBucket(51), "100");
});

test("日本時間の日付と集計単位", () => {
  assert.equal(jstDay(Date.UTC(2026, 11, 13, 14, 59)), "2026-12-13");
  assert.equal(jstDay(Date.UTC(2026, 11, 13, 15, 0)), "2026-12-14");
  assert.equal(periodKey("2026-12-13", "week"), "2026-12-07"); // 日曜 → 月曜始まり
  assert.equal(periodKey("2026-12-14", "week"), "2026-12-14");
  assert.equal(periodKey("2026-12-13", "month"), "2026-12-01");
  assert.deepEqual(periodKeys("2026-12-11", "2026-12-13", "day"), ["2026-12-11", "2026-12-12", "2026-12-13"]);
  assert.deepEqual(periodKeys("2026-11-30", "2026-12-14", "week"), ["2026-11-30", "2026-12-07", "2026-12-14"]);
  assert.deepEqual(periodKeys("2026-11-15", "2027-01-02", "month"), ["2026-11-01", "2026-12-01", "2027-01-01"]);
});

test("分布・中央値・パーセンタイル", () => {
  const bins = [
    { max: 1, label: "1" },
    { max: 3, label: "2-3" },
    { max: Infinity, label: "4+" },
  ];
  assert.deepEqual(histogram([0, 1, 2, 3, 4, 100], bins).map((b) => b.count), [2, 2, 2]);
  assert.equal(median([]), null);
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(percentileFromBuckets({}, 0.95), null);
  assert.equal(percentileFromBuckets({ "50": 95, "1000": 5 }, 0.95), 50);
  assert.equal(percentileFromBuckets({ "50": 90, inf: 10 }, 0.95), Infinity);
});

test("ドラッグ利用の印は meta.drag === true のときだけ", () => {
  assert.deepEqual(parseMeta({ meta: { drag: true } }), { drag: true });
  assert.deepEqual(parseMeta({ meta: { drag: "true" } }), { drag: false });
  assert.deepEqual(parseMeta({}), { drag: false });
  assert.deepEqual(parseMeta(null), { drag: false });
});

const fact = (o: Partial<EventFact>): EventFact => ({
  durationMinutes: 60,
  allDay: false,
  confirmed: false,
  createdAt: Date.UTC(2026, 11, 10),
  confirmedAt: null,
  slots: 3,
  voters: 0,
  ...o,
});

test("ダッシュボード: 定義どおりの分子・分母で集計し、データがなければ0・null", () => {
  const rows: Row[] = [
    { day: "2026-12-12", metric: "pv", dim: "vote", value: 8 },
    { day: "2026-12-13", metric: "pv", dim: "landing", value: 2 },
    { day: "2026-12-13", metric: "pv", dim: "privacy", value: 1 },
    { day: "2026-12-13", metric: "event", dim: "created", value: 4 },
    { day: "2026-12-13", metric: "event", dim: "created_drag", value: 1 },
    { day: "2026-12-13", metric: "event", dim: "confirmed", value: 1 },
    { day: "2026-12-13", metric: "vote", dim: "answered", value: 5 },
    { day: "2026-12-13", metric: "vote", dim: "drag", value: 2 },
    { day: "2026-12-13", metric: "google", dim: "auth_start", value: 4 },
    { day: "2026-12-13", metric: "google", dim: "auth_success", value: 3 },
    { day: "2026-12-13", metric: "ui", dim: "table.vote", value: 2 },
    { day: "2026-12-13", metric: "view", dim: "vote_confirmed", value: 4 },
    { day: "2026-12-13", metric: "cal_add", dim: "vote.google", value: 1 },
    { day: "2026-12-13", metric: "cal_add", dim: "admin.ics", value: 1 },
    { day: "2026-12-13", metric: "api", dim: "events.create.2xx", value: 4 },
    { day: "2026-12-13", metric: "api", dim: "events.create.5xx", value: 1 },
    { day: "2026-12-13", metric: "api_ms", dim: "events.create.100", value: 5 },
    { day: "2026-12-13", metric: "api_ms_sum", dim: "events.create", value: 400 },
  ];
  const H = 3600_000;
  const events = [
    fact({ voters: 3, confirmed: true, confirmedAt: Date.UTC(2026, 11, 10) + 2 * H }),
    fact({ voters: 1 }),
    fact({ allDay: true, durationMinutes: 1440 }),
  ];
  const d = buildDashboard({ from: "2026-12-12", to: "2026-12-13", gran: "day", rows, events, trackingSince: "2026-12-12", generatedAt: 0 });
  assert.equal(d.cards.pv, 11);
  assert.equal(d.cards.created, 4);
  assert.equal(d.cards.voters, 5);
  assert.equal(d.cards.confirmed, 1);
  assert.deepEqual(d.cards.confirmRate, { num: 1, den: 3 }); // 期間内に作成され保存中のイベントのうち確定済み
  assert.deepEqual(d.cards.apiErrorRate, { num: 1, den: 5 });
  assert.deepEqual(d.series.keys, ["2026-12-12", "2026-12-13"]);
  assert.deepEqual(d.series.pv, [8, 3]);
  assert.deepEqual(d.series.created, [0, 4]);
  // 作成 → 投票あり → 確定（同じイベント集合）
  assert.deepEqual([d.events.total, d.events.voted, d.events.confirmed, d.events.allDay], [3, 2, 1, 1]);
  assert.equal(d.events.duration.reduce((a, b) => a + b.count, 0), 2); // 終日は所要時間の分布に含めない
  assert.equal(d.events.medianConfirmHours, 2);
  const f = Object.fromEntries(d.features.map((x) => [x.key, [x.num, x.den]]));
  assert.deepEqual(f.google_success, [3, 4]);
  assert.deepEqual(f.google_use, [3, 10]); // 作成・投票・管理・トップのPV（プライバシーページは除く）
  assert.deepEqual(f.drag_create, [1, 4]);
  assert.deepEqual(f.drag_vote, [2, 5]);
  assert.deepEqual(f.table, [2, 8]);
  assert.deepEqual(f.cal_add, [1, 4]); // 投票ページのクリックのみ（管理ページ分は含めない）
  assert.equal(d.calAdd.find((c) => c.label === "ICS")?.count, 1);
  assert.deepEqual(d.api, [{ label: "イベント作成", requests: 5, c4xx: 0, c5xx: 1, avgMs: 80, p95Ms: 100, p95Over: false }]);

  // データがない期間: 架空の値を出さない
  const empty = buildDashboard({ from: "2026-12-13", to: "2026-12-13", gran: "day", rows: [], events: [], trackingSince: null, generatedAt: 0 });
  assert.equal(empty.cards.pv, 0);
  assert.deepEqual(empty.cards.confirmRate, { num: 0, den: 0 });
  assert.equal(empty.events.medianConfirmHours, null);
  assert.deepEqual(empty.api, []);
  assert.deepEqual(empty.affiliates, []);
  assert.ok(empty.features.every((x) => x.num === 0 && x.den === 0));
});

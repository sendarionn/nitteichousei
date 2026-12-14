import assert from "node:assert/strict";
import { test } from "node:test";
import { aggregateEventDays, breakdown, buildPublicStats, MIN_GROUP, rate, type EventFact } from "../lib/public-stats.ts";
import {
  CLIENT_METRICS,
  deviceClass,
  drain,
  inflowClass,
  isBot,
  isValidMetric,
  jstDay,
  latencyBucket,
  METRICS,
  pageKind,
  PUBLIC_METRICS,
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
  assert.equal(pageKind("/stats"), "other");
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
  assert.equal(isValidMetric("ui", "switch.vote"), true);
  assert.equal(isValidMetric("ui", "table.vote"), false); // 旧仕様の区分は受け付けない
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

test("ドラッグ利用の印は meta.drag === true のときだけ", () => {
  assert.deepEqual(parseMeta({ meta: { drag: true } }), { drag: true });
  assert.deepEqual(parseMeta({ meta: { drag: "true" } }), { drag: false });
  assert.deepEqual(parseMeta({}), { drag: false });
  assert.deepEqual(parseMeta(null), { drag: false });
});

test("公開指標に内部運用指標を含めない", () => {
  const keys = Object.keys(PUBLIC_METRICS);
  for (const k of ["api", "api_ms", "api_ms_sum", "pv_bot"]) assert.ok(!keys.includes(k), k);
  assert.deepEqual(PUBLIC_METRICS.google, ["auth_start", "auth_success"]); // 失敗・空き状況の取得は含めない
  for (const [m, dims] of Object.entries(PUBLIC_METRICS)) for (const d of dims!) assert.ok(isValidMetric(m, d), `${m}:${d}`);
  // 画面から送れる指標に内部運用指標・サーバー側で数える指標を含めない
  for (const m of CLIENT_METRICS) assert.ok(!["api", "api_ms", "api_ms_sum", "event", "vote", "pv", "google"].includes(m), m);
  assert.ok(Object.keys(METRICS).includes("api"));
});

test("率: 分母0は none、10未満は few（値を含めない）、分子が分母を超えても100%まで", () => {
  assert.deepEqual(rate(0, 0), { status: "none" });
  assert.deepEqual(rate(3, 9), { status: "few" });
  assert.deepEqual(rate(3, 10), { status: "ok", num: 3, den: 10, rate: 0.3 });
  assert.deepEqual(rate(12, 10), { status: "ok", num: 10, den: 10, rate: 1 });
  assert.equal(MIN_GROUP, 10);
});

test("内訳: 少数の母集団は非表示、1〜9件の区分は伏せ、合計から逆算できないようにする", () => {
  const b = (...counts: number[]) => breakdown(counts.map((count, i) => ({ label: String(i), count })));
  assert.deepEqual(b(0, 0), { status: "none" });
  assert.deepEqual(b(4, 5), { status: "few" });
  // 1区分だけ少数なら、次に少ない区分も伏せる
  assert.deepEqual(b(30, 12, 3, 0).items!.map((c) => c.count), [30, null, null, 0]);
  // 2区分以上少数ならそのまま伏せる
  assert.deepEqual(b(30, 2, 3, 0).items!.map((c) => c.count), [30, null, null, 0]);
  assert.deepEqual(b(30, 10).items!.map((c) => c.count), [30, 10]);
  assert.equal(b(30, 12, 3, 0).total, 45);
});

const fact = (o: Partial<EventFact>): EventFact => ({
  day: "2026-12-13",
  durationMinutes: 60,
  allDay: false,
  slots: 3,
  voters: 0,
  confirmed: false,
  confirmMinutes: null,
  ...o,
});

test("イベント統計: 作成日ごとに区間の件数だけを保持する", () => {
  const days = aggregateEventDays([
    fact({ voters: 3, confirmed: true, confirmMinutes: 120 }),
    fact({ voters: 1, day: "2026-12-12" }),
    fact({ allDay: true, durationMinutes: 1440 }),
  ]);
  assert.deepEqual(days.map((d) => d.day), ["2026-12-12", "2026-12-13"]);
  const d13 = days[1];
  assert.deepEqual([d13.total, d13.voted, d13.confirmed, d13.allDay], [2, 1, 1, 1]);
  assert.equal(d13.duration.reduce((a, b) => a + b, 0), 1); // 終日は所要時間の分布に含めない
  assert.deepEqual(d13.confirm, [0, 1, 0, 0, 0, 0]); // 1〜6時間
  assert.ok(!("facts" in d13));
});

test("公開統計: 定義どおりの分子・分母、同じイベント集合、架空の値を出さない", () => {
  const rows: Row[] = [
    { day: "2026-12-12", metric: "pv", dim: "vote", value: 8 },
    { day: "2026-12-13", metric: "pv", dim: "landing", value: 2 },
    { day: "2026-12-13", metric: "event", dim: "created", value: 20 },
    { day: "2026-12-13", metric: "event", dim: "created_drag", value: 5 },
    { day: "2026-12-13", metric: "event", dim: "confirmed", value: 9 },
    { day: "2026-12-13", metric: "vote", dim: "answered", value: 30 },
    { day: "2026-12-13", metric: "vote", dim: "first_drag", value: 6 },
    { day: "2026-12-13", metric: "google", dim: "auth_start", value: 10 },
    { day: "2026-12-13", metric: "google", dim: "auth_success", value: 12 }, // 期間の境界で開始より多い
    { day: "2026-12-13", metric: "google_view", dim: "connected", value: 3 },
    { day: "2026-12-13", metric: "google_view", dim: "disconnected", value: 27 },
    { day: "2026-12-13", metric: "ui", dim: "shown.vote", value: 15 },
    { day: "2026-12-13", metric: "ui", dim: "shown.admin", value: 5 },
    { day: "2026-12-13", metric: "ui", dim: "switch.vote", value: 4 },
    { day: "2026-12-13", metric: "cal_view", dim: "vote", value: 12 },
    { day: "2026-12-13", metric: "cal_used", dim: "vote", value: 3 },
    { day: "2026-12-13", metric: "cal_add", dim: "vote.google", value: 9 }, // 同じ表示で複数回押してもクリック数のみ
    { day: "2026-12-13", metric: "cal_add", dim: "vote.ics", value: 2 },
    { day: "2026-12-13", metric: "device", dim: "pc", value: 7 },
    { day: "2026-12-13", metric: "device", dim: "mobile", value: 3 },
  ];
  const facts = [
    ...Array.from({ length: 8 }, () => fact({ voters: 2 })),
    ...Array.from({ length: 4 }, () => fact({ voters: 5, confirmed: true, confirmMinutes: 30 })),
  ];
  const s = buildPublicStats({ from: "2026-12-12", to: "2026-12-13", gran: "day", rows, eventDays: aggregateEventDays(facts), trackingSince: "2026-12-12", eventsSince: "2026-12-13", generatedAt: 0 });
  assert.equal(s.series.confirmed.reduce((a, b) => a + b, 0), 4);
  assert.deepEqual(s.cards, { pv: 10, created: 20, voters: 30, confirmed: 4 });
  assert.deepEqual(s.series.pv, [8, 2]);
  assert.deepEqual(s.events.confirmRate, { status: "ok", num: 4, den: 12, rate: 4 / 12 });
  assert.deepEqual(s.events.votedRate, { status: "ok", num: 12, den: 12, rate: 1 });
  assert.deepEqual(s.events.funnel.items!.map((c) => c.count), [12, 12, 4]);
  assert.equal(s.events.timeToConfirm.status, "few"); // 確定4件
  assert.equal(s.events.participants.status, "ok");
  const f = Object.fromEntries(s.features.map((x) => [x.key, x.rate]));
  assert.deepEqual(f.google_success, { status: "ok", num: 10, den: 10, rate: 1 });
  assert.equal(f.google_connected.rate, 0.1);
  assert.equal(f.drag_create.rate, 0.25);
  assert.equal(f.drag_vote.rate, 0.2);
  assert.equal(f.table.rate, 0.2); // 切り替え4 ÷ 表示20（投票・管理）
  assert.equal(f.cal_add.rate, 0.25); // 1回以上押した表示3 ÷ 表示12（クリック数11ではない）
  assert.ok(s.features.every((x) => x.rate.status !== "ok" || x.rate.rate! <= 1));
  assert.deepEqual(s.calClicks.items!.map((c) => c.count), [null, 0, 0, 0, null]); // 9と2は伏せる
  assert.deepEqual(s.devices.items!.map((c) => c.count), [null, null, 0, 0]);
  // 内部運用指標・個別情報を含まない
  const text = JSON.stringify(s);
  for (const k of ["api", "latency", "5xx", "failures", "botPv", "Ms"]) assert.ok(!text.includes(`"${k}`), k);

  // データがない期間と少数の期間を区別する
  const empty = buildPublicStats({ from: "2026-12-13", to: "2026-12-13", gran: "day", rows: [], eventDays: [], trackingSince: null, eventsSince: null, generatedAt: 0 });
  assert.equal(empty.cards.pv, 0);
  assert.equal(empty.events.confirmRate.status, "none");
  assert.equal(empty.events.funnel.status, "none");
  assert.ok(empty.features.every((x) => x.rate.status === "none"));
  assert.deepEqual(empty.affiliates, []);
  const few = buildPublicStats({ from: "2026-12-13", to: "2026-12-13", gran: "day", rows: [], eventDays: aggregateEventDays([fact({}), fact({})]), trackingSince: null, eventsSince: null, generatedAt: 0 });
  assert.equal(few.events.confirmRate.status, "few");
  assert.deepEqual(few.events.funnel, { status: "few" });
  assert.deepEqual(few.events.slots, { status: "few" });
});

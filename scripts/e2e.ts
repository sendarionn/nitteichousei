// 参加者4人で作成、投票、編集、Googleカレンダー登録リンクを検証する。
// 使い方: BASE_URL=http://localhost:3000 npm run e2e
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";
assert.ok(["localhost", "127.0.0.1", "[::1]"].includes(new URL(BASE).hostname), "検証専用のローカルサーバーで実行してください");

// 1回の実行で各操作の回数制限（IPごと）に達しないよう、リクエストごとに別の送信元として扱う
// 回数制限そのものは別途確認する。本番のサーバーには実行しない
let ipSeq = 0;
const nextIp = () => `198.18.${Math.floor(++ipSeq / 250) % 250}.${ipSeq % 250}`;

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", "X-Real-IP": nextIp(), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: "manual",
  });
  const text = await r.text();
  let json: any = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: r.status, json, text, headers: r.headers };
}

const day = (n: number, h: number) => {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + n);
  d.setUTCHours(h, 0, 0, 0);
  return d.toISOString();
};

// 1. イベントを作成
const created = await call("POST", "/api/events", {
  title: "E2E 定例会議",
  description: "議題: 予算",
  durationMinutes: 60,
  timezone: "Asia/Tokyo",
  starts: [day(3, 1), day(3, 5), day(4, 1)],
});
assert.equal(created.status, 201, created.text);
const { id } = created.json;
assert.deepEqual(Object.keys(created.json), ["id"]);
console.log("作成", id);
const allDayCreated = await call("POST", "/api/events", {
  title: "E2E 終日",
  durationMinutes: 60,
  allDay: true,
  timezone: "America/New_York",
  starts: [day(7, 12)],
});
assert.equal(allDayCreated.status, 201, allDayCreated.text);
const allDayEvent = (await call("GET", `/api/events/${allDayCreated.json.id}`)).json;
assert.equal(allDayEvent.allDay, true);
assert.ok(new Date(allDayEvent.slots[0].end).getTime() - new Date(allDayEvent.slots[0].start).getTime() >= 23 * 3600_000);
assert.ok(new Date(allDayEvent.slots[0].end).getTime() - new Date(allDayEvent.slots[0].start).getTime() <= 25 * 3600_000);
// イベント名は必須（未指定・空欄・空白のみは400）
for (const title of [undefined, "", " 　"]) {
  const r = await call("POST", "/api/events", { title, durationMinutes: 60, timezone: "Asia/Tokyo", starts: [day(3, 1)] });
  assert.equal(r.status, 400, String(title));
  assert.equal(r.json.error, "イベント名を入力してください");
}
// トップは作成フォームを含み、旧 /new はクエリを維持してトップへ転送する
const landing = await call("GET", "/");
assert.equal(landing.status, 200);
for (const t of ["日程調整ツール", "イベント名", "所要時間", "終日", "候補日時", "プライバシーポリシー"]) assert.ok(landing.text.includes(t), t);
assert.equal(landing.text.includes('href="/new"'), false);
assert.doesNotMatch(landing.text, /無料・登録不要|候補日時を選択|共有・投票|class="steps"/);
const newPage = await call("GET", "/new");
assert.equal(newPage.status, 307);
assert.equal(new URL(newPage.headers.get("location")!, BASE).pathname, "/");
const oldGoogleReturn = await call("GET", "/new?google=denied");
assert.equal(oldGoogleReturn.status, 307);
assert.equal(new URL(oldGoogleReturn.headers.get("location")!, BASE).search, "?google=denied");

const ev0 = (await call("GET", `/api/events/${id}`)).json;
const [s1, s2, s3] = ev0.slots.map((s: any) => s.id);
assert.equal(ev0.slots.length, 3);
assert.equal(JSON.stringify(ev0).includes("admin"), false, "公開APIに管理情報が含まれない");

// 2. 参加者4人が登録・投票（佐藤は選択してから登録、高橋は名前のみで未回答、田中は全候補不参加）
const session = async (eventId: string) => {
  const path = `/api/events/${eventId}/responses`;
  const res = await call("GET", path, undefined, { "x-vote-session": "1" });
  const header = res.headers.get("set-cookie") ?? "";
  assert.ok(header.includes("HttpOnly") && header.includes("Path=" + path) && /SameSite=lax/i.test(header));
  return header.split(";")[0];
};
const reg2 = async (eventId: string, body: unknown) => {
  const cookie = await session(eventId);
  const r = await call("POST", `/api/events/${eventId}/responses`, body, { cookie });
  assert.equal("editToken" in r.json, false);
  return { ...r, cookie };
};
const reg = (body: unknown) => reg2(id, body);
const a = await reg({ name: "佐藤", email: "sato@example.com", available: [s1, s3] });
// 2候補が同率最多の間は登録対象を決めない。
const tiedPage = await call("GET", `/e/${id}`);
assert.equal(tiedPage.status, 200);
assert.match(tiedPage.text, /class="results"/);
assert.doesNotMatch(tiedPage.text, /calendar-target|calendar-option|Googleカレンダーに追加|まだ参加票がありません/);
const b = await reg({ name: "鈴木", email: "" });
const c = await reg({ name: "高橋", email: "takahashi@example.com" });
const d = await reg({ name: "田中", available: [] });
for (const r of [a, b, c, d]) assert.equal(r.status, 201, r.text);
assert.equal((await reg({ name: "" })).status, 400);
assert.equal((await reg({ name: "x", available: ["unknown"] })).status, 400);

// 鈴木は登録後にクリックごとに自動保存（最後の状態が残る）
const pb = `/api/events/${id}/responses/${b.json.participantId}`;
const tb = { cookie: b.cookie };
assert.equal((await call("POST", `/api/events/${id}/responses`, { name: "重複" }, tb)).status, 409);
assert.equal((await call("POST", `/api/events/${id}/responses`, { name: "Cookieなし" })).status, 403);
const restored = await call("GET", `/api/events/${id}/responses`, undefined, { ...tb, "x-vote-session": "1" });
assert.equal(restored.json.own.participantId, b.json.participantId);
for (const [i, available] of [[s2], [s2, s3], [s3]].entries()) {
  const saved = await call("PUT", pb, { available }, { ...tb, "x-response-revision": String(i) });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.revision, i + 1);
}
assert.equal((await call("PUT", pb, { available: [] }, tb)).status, 409);
assert.equal((await call("DELETE", pb, undefined, tb)).status, 409);

// 3. 旧クライアントが送ったメールアドレスは保存・返却されず、未回答と全候補不参加が区別される
const pub = await call("GET", `/api/events/${id}`);
assert.equal(pub.text.includes("example.com"), false);
const byName = Object.fromEntries(pub.json.participants.map((p: any) => [p.name, p]));
assert.deepEqual(byName["佐藤"].available.sort(), [s1, s3].sort());
assert.deepEqual(byName["鈴木"].available, [s3]);
assert.equal(byName["高橋"].answered, false);
assert.equal(byName["田中"].answered, true);
assert.deepEqual(byName["田中"].available, []);

// 4. 回答の編集: トークンなし・他人のトークンは拒否、名前だけの変更で回答は維持
const pa = `/api/events/${id}/responses/${a.json.participantId}`;
assert.equal((await call("GET", pa)).status, 403);
assert.equal((await call("GET", pa, undefined, tb)).status, 403);
assert.equal((await call("PUT", pa, { available: [s2] }, tb)).status, 403);
const own = await call("GET", pa, undefined, { cookie: a.cookie });
assert.equal("email" in own.json, false);
assert.equal(own.text.includes("example.com"), false);
assert.equal((await call("PUT", pa, { name: "佐藤花子", email: "sato2@example.com" }, { cookie: a.cookie })).status, 200);
const own2 = await call("GET", pa, undefined, { cookie: a.cookie });
assert.equal(own2.json.name, "佐藤花子");
assert.equal(own2.text.includes("example.com"), false);
assert.deepEqual(own2.json.available.sort(), [s1, s3].sort());

// 5. 廃止したAPIへの要求も確認する
const schedule = (eventId: string, version: number, slotId?: string) =>
  call("POST", `/api/events/${eventId}/schedule`, { action: slotId ? "confirm" : "reopen", version, slotId });
const adminH = (t: string) => ({ "x-admin-token": t });

// 0分の点の予定を作成し、投票後も時刻を引き延ばさない
const point = await call("POST", "/api/events", {
  title: "E2E 点", durationMinutes: 0, timezone: "Asia/Tokyo", starts: [day(5, 15)],
});
assert.equal(point.status, 201, point.text);
const pointPath = `/api/events/${point.json.id}`;
const pointSlot = (await call("GET", pointPath)).json.slots[0];
assert.equal(pointSlot.start, pointSlot.end);
assert.equal((await reg2(point.json.id, { name: "参加者", available: [pointSlot.id] })).status, 201);

// 終日イベントも日単位の候補で投票する
const allDaySlot = allDayEvent.slots[0].id;
const allDayResponse = await reg2(allDayCreated.json.id, {
  name: "終日参加者",
  available: [allDaySlot],
});
assert.equal(allDayResponse.status, 201, allDayResponse.text);
const allDayPublic = await call("GET", `/api/events/${allDayCreated.json.id}`);
assert.equal(allDayPublic.json.status, "open");
assert.deepEqual(allDayPublic.json.participants[0].available, [allDaySlot]);

assert.equal((await call("GET", "/api/admin", undefined, adminH("x".repeat(32)))).status, 404);
assert.equal((await call("GET", "/api/admin")).status, 404);

// 6. 旧APIからも投票を締め切れず、最多票の候補だけを登録対象として表示する
assert.equal((await schedule(id, 0, s1)).status, 404);
assert.equal((await schedule(id, 0)).status, 404);
assert.equal((await call("GET", `/api/events/${id}/ics`)).status, 404);
const page = await call("GET", `/e/${id}`);
assert.match(page.text, /property="og:title" content="E2E 定例会議"/);
assert.match(page.text.split("</head>")[0], /property="og:description" content="[0-9]+\/[0-9]+\(.\)、[0-9]+\/[0-9]+\(.\)"/);
assert.match(page.text, /この日程調整を共有/);
assert.equal((page.text.match(/class="home-link"/g) ?? []).length, 1);
assert.match(page.text, /Googleカレンダーに追加/);
assert.match(page.text, /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
assert.doesNotMatch(page.text, /開催日時を確定|確定を解除|outlook\.|Appleカレンダー|ICSファイル/);
assert.equal((page.text.match(/class="calendar-target"/g) ?? []).length, 1);
assert.doesNotMatch(page.text, /class="totals"|>合計<\/th>/);
const resultRows = page.text.match(/<tbody>(.*?)<\/tbody>/s)?.[1].match(/<tr.*?<\/tr>/gs) ?? [];
assert.ok(resultRows.length >= 3);
for (const row of resultRows) assert.equal((row.match(/data-calendar-target="true"/g) ?? []).length, 1);
assert.doesNotMatch(page.text, /calendar-choice-row|calendar-choice-list|class="calendar-option"/);
const winner = ev0.slots.find((s: { id: string }) => s.id === s3);
const dates = [winner.start, winner.end].map(d => new Date(d).toISOString().replace(/[-:]/g, "").replace(".000Z", "Z")).join("/");
assert.ok(page.text.includes("dates=" + encodeURIComponent(dates)));
assert.equal(page.text.includes("example.com"), false, "共有ページにメールアドレスが出ない");

// 9. Google未設定でもエラーにならない
const gs = await call("GET", "/api/google/status");
console.log("google status", gs.json);
assert.equal((await call("POST", "/api/google/freebusy", { timeMin: day(0, 0), timeMax: day(1, 0) })).status, 401);

// 10. 過大な入力は 413
const big = await call("POST", "/api/events", { title: "x", description: "a".repeat(40_000), durationMinutes: 60, timezone: "Asia/Tokyo", starts: [day(3, 1)] });
assert.equal(big.status, 413);

// 11. 削除: 参加者本人による回答の削除（他人のトークンは拒否）
const pd = `/api/events/${id}/responses/${d.json.participantId}`;
assert.equal((await call("DELETE", pd, undefined, { cookie: a.cookie })).status, 403);
assert.equal((await call("DELETE", pd, undefined, { cookie: d.cookie })).status, 200);
assert.equal((await call("GET", `/api/events/${id}`)).json.participants.length, 3);
assert.equal((await call("DELETE", "/api/admin", undefined, adminH("z".repeat(32)))).status, 405);
assert.equal((await call("DELETE", `/api/events/${id}`)).status, 405);
assert.equal((await call("POST", "/api/admin/confirm", { slotId: s1 })).status, 404);
// 古い版・回答リビジョンでの更新を拒否し、正しい版で再投票できる
const edit = { cookie: a.cookie, "x-response-revision": "1" };
assert.equal((await call("PUT", pa, { available: [] }, { ...edit, "x-event-version": "1" })).status, 409);
assert.equal((await call("PUT", pa, { available: [s1] }, edit)).status, 200);
assert.equal((await call("PUT", pa, { available: [] }, edit)).status, 409);
console.log("OK 再投票と競合防止");

// 12. セキュリティ: 不正な入力・権限・CSRF・応答内容
const raw = (path: string, init: RequestInit) =>
  fetch(BASE + path, { redirect: "manual", ...init, headers: { "X-Real-IP": nextIp(), ...(init.headers as Record<string, string>) } });
const ev2 = (await call("POST", "/api/events", { title: "E2E 2", durationMinutes: 30, timezone: "Asia/Tokyo", starts: [day(5, 1), day(5, 2)] })).json;
const ev3 = (await call("POST", "/api/events", { title: "E2E 3", durationMinutes: 30, timezone: "Asia/Tokyo", starts: [day(6, 1)] })).json;
const e2 = (await call("GET", `/api/events/${ev2.id}`)).json;
const e3 = (await call("GET", `/api/events/${ev3.id}`)).json;

// 不正なJSON・型・Content-Type・日時
const evil = { title: "E2E evil", durationMinutes: 60, timezone: "Asia/Tokyo", starts: [day(3, 1)] };
assert.equal((await raw("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{bad" })).status, 400);
assert.equal((await call("POST", "/api/events", [evil])).status, 400);
assert.equal((await call("POST", "/api/events", { ...evil, durationMinutes: "60" })).status, 400);
assert.equal((await call("POST", "/api/events", { ...evil, starts: ["2026"] })).status, 400);
assert.equal((await call("POST", "/api/events", { ...evil, starts: [new Date(Date.now() + 400 * 86400_000).toISOString()] })).status, 400);
assert.equal((await raw("/api/events", { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify(evil) })).status, 415);
assert.equal((await raw("/api/events", { method: "POST", body: new URLSearchParams({ a: "1" }) })).status, 415);
// Content-Length なし（chunked）でも32KBを超えた時点で拒否
const stream = new ReadableStream({
  start(c) {
    for (let i = 0; i < 64; i++) c.enqueue(new TextEncoder().encode("a".repeat(1024)));
    c.close();
  },
});
assert.equal((await raw("/api/events", { method: "POST", headers: { "Content-Type": "application/json" }, body: stream, duplex: "half" } as RequestInit)).status, 413);

// CSRF: クロスサイトからの状態変更は 403（ブラウザが付ける Origin / Sec-Fetch-Site で判定）
assert.equal((await call("POST", "/api/events", evil, { Origin: "https://evil.example" })).status, 403);
assert.equal((await call("POST", "/api/google/disconnect", {}, { "Sec-Fetch-Site": "cross-site" })).status, 403);
for (const action of ["confirm", "reopen"]) {
  assert.equal((await call("POST", `/api/events/${ev2.id}/schedule`, { action, slotId: e2.slots[0].id, version: 0 }, { Origin: "https://evil.example" })).status, 403);
}
assert.equal((await call("GET", `/api/events/${ev2.id}`)).status, 200);

// 別イベントの権限では操作できない
const raceCookie = await session(ev2.id);
const race = await Promise.all([1, 2].map(() => call("POST", `/api/events/${ev2.id}/responses`, { name: "A2", available: [e2.slots[0].id] }, { cookie: raceCookie })));
assert.deepEqual(race.map(r => r.status).sort(), [201, 409]);
const p2 = race.find(r => r.status === 201)!.json;
const p3 = await reg2(ev3.id, { name: "A3" });
assert.equal((await call("GET", `/api/events/${ev3.id}/responses/${p2.participantId}`, undefined, { cookie: raceCookie })).status, 404);
assert.equal((await call("PUT", `/api/events/${ev2.id}/responses/${p2.participantId}`, { available: [] }, { cookie: p3.cookie })).status, 403);
assert.equal((await call("DELETE", `/api/events/${ev2.id}/responses/${p2.participantId}`, undefined, { cookie: p3.cookie })).status, 403);
assert.equal((await call("PUT", `/api/events/${ev2.id}/responses/${p2.participantId}`, { available: [e3.slots[0].id] }, { cookie: raceCookie })).status, 400);
assert.equal((await schedule(ev3.id, 0, e2.slots[0].id)).status, 404);
assert.equal((await call("PUT", `/api/events/${ev2.id}/responses/${p2.participantId}`, { available: [] }, adminH("x".repeat(32)))).status, 403);

assert.equal((await call("GET", `/api/events/${ev2.id}/responses/${p2.participantId}`)).status, 403);
// 形式外のID・トークン
assert.equal((await call("GET", `/api/events/${encodeURIComponent("x' or '1'='1")}`)).status, 404);
assert.equal((await call("GET", `/api/events/${ev2.id}/responses/${encodeURIComponent("1 or 1=1")}`, undefined, { cookie: raceCookie })).status, 404);
assert.equal((await call("PUT", `/api/events/${ev2.id}/responses/${p2.participantId}`, { available: [] }, { "x-edit-token": "' or 1=1--" })).status, 403);
assert.equal((await call("GET", "/api/admin", undefined, adminH("' or 1=1--"))).status, 404);

// SQLインジェクション・XSS: 文字列はそのまま保存され、HTMLではエスケープされる
const inj = "x'); drop table events;--<script>alert(1)</script>";
const pi = await reg2(ev2.id, { name: inj.slice(0, 50) });
assert.equal(pi.status, 201);
const e2b = (await call("GET", `/api/events/${ev2.id}`)).json;
assert.ok(e2b.participants.some((p: any) => p.name === inj.slice(0, 50)));
const html = await call("GET", `/e/${ev2.id}`);
assert.equal(html.text.includes("<script>alert(1)"), false);

// 公開APIにトークンやハッシュを含めない
const publicResponse = await call("GET", `/api/events/${ev2.id}`);
assert.equal(/token|hash/i.test(publicResponse.text), false);
assert.equal(publicResponse.text.includes(raceCookie.split("=")[1]), false);

// ページのセキュリティヘッダー（CSP は nonce 付きで、ページ内の script はすべて nonce を持つ）
const top = await raw("/", {});
const policy = top.headers.get("content-security-policy") ?? "";
const nonce = policy.match(/'nonce-([^']+)'/)?.[1];
assert.ok(nonce, "CSP に nonce がある");
assert.match(policy, /frame-ancestors 'none'/);
assert.match(policy, /object-src 'none'/);
const topHtml = await top.text();
const scripts = topHtml.match(/<script\b[^>]*>/g) ?? [];
assert.ok(scripts.length > 0);
for (const tag of scripts) assert.ok(tag.includes(`nonce="${nonce}"`), tag);
assert.notEqual((await raw("/", {})).headers.get("content-security-policy"), policy, "nonce はリクエストごとに変わる");
assert.equal(top.headers.get("x-frame-options"), "DENY");
assert.equal(top.headers.get("x-content-type-options"), "nosniff");
const ep = await raw(`/e/${ev2.id}`, {});
assert.match(ep.headers.get("cache-control") ?? "", /no-store/);
assert.match(ep.headers.get("x-robots-tag") ?? "", /noindex/);
assert.equal((await raw("/admin", {})).headers.get("referrer-policy"), "no-referrer");

// Google: 未連携の取得は401、OAuthの戻りで state がなければ拒否
assert.equal((await call("POST", "/api/google/freebusy", { timeMin: day(0, 0), timeMax: day(1, 0) })).status, 401);
const cb = await raw("/api/google/callback?code=x&state=y", {});
assert.equal(cb.status, 303);
assert.match(cb.headers.get("location") ?? "", /google=denied/);
if (gs.json.configured) {
  const auth = await raw(`/api/google/auth?returnTo=${encodeURIComponent("//evil.example")}`, {});
  const loc = new URL(auth.headers.get("location") ?? "");
  assert.equal(loc.hostname, "accounts.google.com");
  assert.equal(loc.searchParams.get("scope"), "https://www.googleapis.com/auth/calendar.freebusy");
  assert.equal(loc.searchParams.get("code_challenge_method"), "S256");
  assert.match(loc.searchParams.get("code_challenge") ?? "", /^[A-Za-z0-9_-]{43}$/);
  assert.equal(loc.searchParams.get("access_type"), "online");
  const sc = auth.headers.get("set-cookie") ?? "";
  assert.match(sc, /Path=\/api\/google\/callback/);
  assert.match(sc, /HttpOnly/i);
  assert.match(sc, /SameSite=lax/i);
  // 戻り先は外部にならない
  const saved = decodeURIComponent(sc.match(/g_state=([^;]+)/)?.[1] ?? "");
  assert.equal(JSON.parse(saved).returnTo, "/");
  // state 不一致は拒否し、state Cookie を消す
  const cb2 = await raw(`/api/google/callback?code=x&state=wrong`, { headers: { cookie: `g_state=${encodeURIComponent(saved)}` } });
  assert.match(cb2.headers.get("location") ?? "", /google=denied/);
  assert.match(cb2.headers.get("set-cookie") ?? "", /g_state=;.*Max-Age=0/i);
  console.log("google oauth 開始・state 検証 OK");
}

console.log("OK セキュリティ検証");

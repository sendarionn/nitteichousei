// 主催者1人・参加者4人で、作成→投票→編集→確定→ICSまでをAPI経由で検証する
// 使い方: BASE_URL=http://localhost:3000 npm run e2e
import assert from "node:assert/strict";

const BASE = process.env.BASE_URL ?? "http://localhost:3000";

async function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(BASE + path, {
    method,
    headers: { "Content-Type": "application/json", ...headers },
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

// 1. 主催者がイベントを作成
const created = await call("POST", "/api/events", {
  title: "E2E 定例会議",
  description: "議題: 予算",
  durationMinutes: 60,
  timezone: "Asia/Tokyo",
  starts: [day(3, 1), day(3, 5), day(4, 1)],
});
assert.equal(created.status, 201, created.text);
const { id, adminToken } = created.json;
console.log("作成", id);

const ev0 = (await call("GET", `/api/events/${id}`)).json;
const [s1, s2, s3] = ev0.slots.map((s: any) => s.id);
assert.equal(ev0.slots.length, 3);
assert.equal(JSON.stringify(ev0).includes("admin"), false, "公開APIに管理情報が含まれない");

// 2. 参加者4人が登録・投票（佐藤は選択してから登録、高橋は名前のみで未回答、田中は全候補不参加）
const reg = (body: unknown) => call("POST", `/api/events/${id}/responses`, body);
const a = await reg({ name: "佐藤", email: "sato@example.com", available: [s1, s3] });
const b = await reg({ name: "鈴木", email: "" });
const c = await reg({ name: "高橋", email: "takahashi@example.com" });
const d = await reg({ name: "田中", available: [] });
for (const r of [a, b, c, d]) assert.equal(r.status, 201, r.text);
assert.equal((await reg({ name: "" })).status, 400);
assert.equal((await reg({ name: "x", available: ["unknown"] })).status, 400);

// 鈴木は登録後にクリックごとに自動保存（最後の状態が残る）
const pb = `/api/events/${id}/responses/${b.json.participantId}`;
const tb = { "x-edit-token": b.json.editToken };
for (const av of [[s2], [s2, s3], [s3]]) assert.equal((await call("PUT", pb, { available: av }, tb)).status, 200);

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
const own = await call("GET", pa, undefined, { "x-edit-token": a.json.editToken });
assert.equal("email" in own.json, false);
assert.equal(own.text.includes("example.com"), false);
assert.equal((await call("PUT", pa, { name: "佐藤花子", email: "sato2@example.com" }, { "x-edit-token": a.json.editToken })).status, 200);
const own2 = await call("GET", pa, undefined, { "x-edit-token": a.json.editToken });
assert.equal(own2.json.name, "佐藤花子");
assert.equal(own2.text.includes("example.com"), false);
assert.deepEqual(own2.json.available.sort(), [s1, s3].sort());

// 5. 管理API: 不正トークンは404、正しいトークンで集計取得
const adminH = (t: string) => ({ "x-admin-token": t });
assert.equal((await call("GET", "/api/admin", undefined, adminH("x".repeat(32)))).status, 404);
assert.equal((await call("GET", "/api/admin")).status, 404);
const adm = await call("GET", "/api/admin", undefined, adminH(adminToken));
assert.equal(adm.status, 200);
assert.equal("emailCount" in adm.json || "emailEnabled" in adm.json, false);
assert.equal(adm.text.includes("example.com"), false);

// 確定前のICSは取得できない
assert.equal((await call("GET", `/api/events/${id}/ics`)).status, 404);

// 6. 主催者が日程を確定（最多は s3）
assert.equal((await call("POST", "/api/admin/confirm", { slotId: s3 }, adminH("y".repeat(32)))).status, 404);
const conf = await call("POST", "/api/admin/confirm", { slotId: s3 }, adminH(adminToken));
assert.equal(conf.status, 200, conf.text);
assert.deepEqual(conf.json, { ok: true });
assert.equal((await call("POST", "/api/admin/confirm", { slotId: s1 }, adminH(adminToken))).status, 409);

// 7. 確定後は投票・編集を受け付けない
assert.equal((await reg({ name: "山田", available: [s1] })).status, 409);
assert.equal((await call("PUT", pa, { available: [] }, { "x-edit-token": a.json.editToken })).status, 409);

// 8. 確定ページとICS
const ics = await call("GET", `/api/events/${id}/ics`);
assert.equal(ics.status, 200);
assert.match(ics.headers.get("content-type") ?? "", /text\/calendar/);
assert.match(ics.text, /SUMMARY:E2E 定例会議/);
const page = await call("GET", `/e/${id}`);
assert.match(page.text, /開催日時（確定）/);
assert.match(page.text, /Googleカレンダーに追加/);
assert.match(page.text, /calendar\.google\.com\/calendar\/render\?action=TEMPLATE/);
assert.match(page.text, /outlook\.live\.com/);
assert.match(page.text, /outlook\.office\.com/);
assert.equal(page.text.includes("example.com"), false, "確定ページにメールアドレスが出ない");

// 9. Google未設定でもエラーにならない
const gs = await call("GET", "/api/google/status");
console.log("google status", gs.json);
assert.equal((await call("POST", "/api/google/freebusy", { timeMin: day(0, 0), timeMax: day(1, 0) })).status, 401);

// 10. 過大な入力は 413
const big = await call("POST", "/api/events", { title: "x", description: "a".repeat(40_000), durationMinutes: 60, timezone: "Asia/Tokyo", starts: [day(3, 1)] });
assert.equal(big.status, 413);

// 11. 削除: 参加者本人による回答の削除（他人のトークンは拒否）、主催者によるイベントの削除
const pd = `/api/events/${id}/responses/${d.json.participantId}`;
assert.equal((await call("DELETE", pd, undefined, { "x-edit-token": a.json.editToken })).status, 403);
assert.equal((await call("DELETE", pd, undefined, { "x-edit-token": d.json.editToken })).status, 200);
assert.equal((await call("GET", `/api/events/${id}`)).json.participants.length, 3);
assert.equal((await call("DELETE", "/api/admin", undefined, adminH("z".repeat(32)))).status, 404);
assert.equal((await call("DELETE", "/api/admin", undefined, adminH(adminToken))).status, 200);
assert.equal((await call("GET", `/api/events/${id}`)).status, 404);
assert.equal((await call("GET", "/api/admin", undefined, adminH(adminToken))).status, 404);

console.log(`OK イベント ${id} の作成から削除まで完了`);

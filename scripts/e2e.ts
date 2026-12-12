// 主催者1人・参加者3人で、作成→投票→編集→確定→ICSまでをAPI経由で検証する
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

// 2. 参加者3人が投票
const vote = (name: string, email: string, a: string[]) =>
  call("POST", `/api/events/${id}/responses`, { name, email, answers: { [s1]: a[0], [s2]: a[1], [s3]: a[2] } });
const a = await vote("佐藤", "sato@example.com", ["yes", "no", "yes"]);
const b = await vote("鈴木", "", ["maybe", "yes", "yes"]);
const c = await vote("高橋", "takahashi@example.com", ["no", "yes", "no"]);
for (const r of [a, b, c]) assert.equal(r.status, 201, r.text);

// 未回答の候補がある投票は拒否
assert.equal((await call("POST", `/api/events/${id}/responses`, { name: "x", answers: { [s1]: "yes" } })).status, 400);

// 3. 公開APIにメールアドレスが出ない
const pub = await call("GET", `/api/events/${id}`);
assert.equal(pub.text.includes("example.com"), false);
assert.equal(pub.json.participants.length, 3);

// 4. 回答の編集: トークンなし・他人のトークンは拒否
const pa = `/api/events/${id}/responses/${a.json.participantId}`;
assert.equal((await call("GET", pa)).status, 403);
assert.equal((await call("GET", pa, undefined, { "x-edit-token": b.json.editToken })).status, 403);
const own = await call("GET", pa, undefined, { "x-edit-token": a.json.editToken });
assert.equal(own.json.email, "sato@example.com");
const upd = await call(
  "PUT",
  pa,
  { name: "佐藤", email: "sato@example.com", answers: { [s1]: "yes", [s2]: "maybe", [s3]: "yes" } },
  { "x-edit-token": a.json.editToken },
);
assert.equal(upd.status, 200, upd.text);
const ev1 = (await call("GET", `/api/events/${id}`)).json;
assert.equal(ev1.participants.find((p: any) => p.id === a.json.participantId).answers[s2], "maybe");

// 5. 管理API: 不正トークンは404、正しいトークンで集計取得
assert.equal((await call("GET", `/api/admin/${"x".repeat(32)}`)).status, 404);
const adm = await call("GET", `/api/admin/${adminToken}`);
assert.equal(adm.status, 200);
assert.equal(adm.json.emailCount, 2);

// 確定前のICSは取得できない
assert.equal((await call("GET", `/api/events/${id}/ics`)).status, 404);

// 6. 主催者が日程を確定（最多の s3 ではなく任意の候補も選べるが、ここでは s3）
assert.equal((await call("POST", `/api/admin/${"y".repeat(32)}/confirm`, { slotId: s3 })).status, 404);
const conf = await call("POST", `/api/admin/${adminToken}/confirm`, { slotId: s3 });
assert.equal(conf.status, 200, conf.text);
assert.deepEqual(conf.json.mail, { total: 2, failed: 0 });
assert.equal((await call("POST", `/api/admin/${adminToken}/confirm`, { slotId: s1 })).status, 409);

// 7. 確定後は投票・編集を受け付けない
assert.equal((await vote("田中", "", ["yes", "yes", "yes"])).status, 409);
assert.equal(
  (await call("PUT", pa, { name: "佐藤", answers: { [s1]: "no", [s2]: "no", [s3]: "no" } }, { "x-edit-token": a.json.editToken })).status,
  409,
);

// 8. 確定ページとICS
const ics = await call("GET", `/api/events/${id}/ics`);
assert.equal(ics.status, 200);
assert.match(ics.headers.get("content-type") ?? "", /text\/calendar/);
assert.match(ics.text, /SUMMARY:E2E 定例会議/);
const page = await call("GET", `/e/${id}`);
assert.match(page.text, /開催日時（確定）/);
assert.match(page.text, /calendar\.google\.com/);
assert.match(page.text, /outlook\.live\.com/);
assert.match(page.text, /outlook\.office\.com/);
assert.equal(page.text.includes("example.com"), false, "確定ページにメールアドレスが出ない");

// 9. Google未設定でもエラーにならない
const gs = await call("GET", "/api/google/status");
console.log("google status", gs.json);
assert.equal((await call("POST", "/api/google/freebusy", { timeMin: day(0, 0), timeMax: day(1, 0) })).status, 401);

console.log(`OK 投票URL: ${BASE}/e/${id}  管理URL: ${BASE}/a/${adminToken}`);

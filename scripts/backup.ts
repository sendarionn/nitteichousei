// DATABASE_URL のDBから全テーブルをJSONに書き出す
// 使い方: DATABASE_URL=... node scripts/backup.ts backups/2026-12-13.json
// 出力には参加者の名前などの個人データが含まれる。リポジトリにはコミットせず、運用者の手元で管理する
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import pg from "pg";

// メール通知の廃止後は email 列がないが、移行前のDBから書き出す場合も含めない
const withoutEmail = ({ email: _email, ...row }: Record<string, unknown>) => row;

const out = process.argv[2];
const url = process.env.DATABASE_URL;
if (!url || !out) {
  console.error("使い方: DATABASE_URL=... node scripts/backup.ts <出力ファイル>");
  process.exit(1);
}
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  // 4テーブルを同じ時点の内容で読む
  await client.query("begin isolation level repeatable read read only");
  const data: Record<string, unknown[]> = {};
  for (const t of ["events", "slots", "participants", "answers"]) {
    data[t] = (await client.query(`select * from ${t}`)).rows.map(withoutEmail);
  }
  await client.query("commit");
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data }), { mode: 0o600 });
  console.log(`書き出し完了: ${Object.entries(data).map(([t, r]) => `${t} ${r.length}件`).join(", ")}`);
} finally {
  await client.end();
}

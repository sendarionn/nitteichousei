// backup.ts で書き出したJSONを、空のDBに復元する（既存データの上書きはしない）
// 使い方: DATABASE_URL=... node scripts/restore.ts backups/2026-12-13.json
import { readFileSync } from "node:fs";
import pg from "pg";
import { BACKFILL_EXPIRY, SCHEMA } from "../lib/schema.ts";

const file = process.argv[2];
const url = process.env.DATABASE_URL;
if (!url || !file) {
  console.error("使い方: DATABASE_URL=... node scripts/restore.ts <バックアップファイル>");
  process.exit(1);
}
const { data } = JSON.parse(readFileSync(file, "utf8")) as { data: Record<string, Record<string, unknown>[]> };
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  await client.query(SCHEMA);
  const [{ n }] = (await client.query("select count(*)::int as n from events")).rows;
  if (n > 0) throw new Error("復元先のDBにデータがあります。空のDB（Neonでは新しいブランチなど）を指定してください");
  await client.query("begin");
  // 外部キーの順に挿入する
  for (const t of ["events", "slots", "participants", "answers"]) {
    for (const row of data[t] ?? []) {
      // メール通知の廃止前のバックアップに含まれる参加者の email は復元しない
      const cols = Object.keys(row).filter((c) => !(t === "participants" && c === "email"));
      await client.query(
        `insert into ${t} (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")})`,
        cols.map((c) => row[c]),
      );
    }
  }
  await client.query(BACKFILL_EXPIRY);
  await client.query("commit");
  console.log(`復元完了: ${Object.entries(data).map(([t, r]) => `${t} ${r.length}件`).join(", ")}`);
} catch (e) {
  await client.query("rollback").catch(() => undefined);
  console.error(`復元できませんでした: ${(e as Error).message}`);
  process.exitCode = 1;
} finally {
  await client.end();
}

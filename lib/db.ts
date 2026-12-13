import "server-only";
import { DbUnavailableError, isConnectionError } from "./db-errors.ts";
import { secureDbUrl } from "./db-url.ts";
import { SCHEMA } from "./schema.ts";

export { DbUnavailableError };

// DATABASE_URL があれば PostgreSQL に接続し、なければ組み込みの PGlite を使う
// どちらも同じSQL（$1 形式のプレースホルダ）で扱う

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

type Db = {
  query: Query;
  tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
};



function wrap(e: unknown): unknown {
  return isConnectionError(e) ? new DbUnavailableError("database unavailable") : e;
}

async function createPg(url: string): Promise<Db> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    parsed = new URL("invalid:");
  }
  if (parsed.protocol !== "postgres:" && parsed.protocol !== "postgresql:") {
    // 値は秘密情報を含むためログに出さない
    console.error("[db] DATABASE_URL の形式が不正です");
    throw new DbUnavailableError("invalid DATABASE_URL");
  }
  try {
    parsed = secureDbUrl(parsed, process.env.NODE_ENV === "production");
  } catch (e) {
    console.error("[db] 本番のDB接続では TLS の証明書検証を無効にできません（sslmode を確認してください）");
    throw e;
  }
  const { default: pg } = await import("pg");
  // Neon の無料枠では一定時間でDBが休止し接続が切れるため、アイドル接続を短く保ち、切断エラーでプロセスを落とさない
  const pool = new pg.Pool({
    connectionString: parsed.toString(),
    max: 3,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 15_000,
  });
  pool.on("error", (e) => console.error(`[db] idle client error: ${(e as { code?: string }).code ?? e.name}`));
  try {
    await pool.query(SCHEMA);
  } catch (e) {
    console.error(`[db] 接続または初期化に失敗しました: ${(e as { code?: string }).code ?? (e as Error).name}`);
    await pool.end().catch(() => undefined);
    throw new DbUnavailableError("database unavailable");
  }
  const run = async <T>(f: () => Promise<T>) => {
    try {
      return await f();
    } catch (e) {
      throw wrap(e);
    }
  };
  return {
    query: (sql, params = []) => run(async () => (await pool.query(sql, params)).rows),
    tx: async (fn) => {
      const client = await run(() => pool.connect());
      try {
        await client.query("begin");
        const r = await fn(async (sql, params = []) => (await client.query(sql, params)).rows);
        await client.query("commit");
        return r;
      } catch (e) {
        await client.query("rollback").catch(() => undefined);
        throw wrap(e);
      } finally {
        client.release();
      }
    },
  };
}

async function createPglite(): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const { mkdirSync } = await import("node:fs");
  const dir = process.env.PGLITE_DIR ?? ".data/pglite";
  mkdirSync(dir, { recursive: true });
  const db = await PGlite.create(dir);
  await db.exec(SCHEMA);
  return {
    query: async (sql, params = []) => (await db.query(sql, params)).rows as never,
    tx: (fn) => db.transaction((t) => fn(async (sql, params = []) => (await t.query(sql, params)).rows as never)),
  };
}

const g = globalThis as unknown as { __db?: Promise<Db> };

// 本番（NODE_ENV=production）では DATABASE_URL を必須とし、PGlite にフォールバックしない
// ただし PGLITE_DIR を明示した場合のみ、ローカルでの本番モード検証用に PGlite を使う
export function db(): Promise<Db> {
  if (!g.__db) {
    const url = process.env.DATABASE_URL;
    if (url) g.__db = createPg(url);
    else if (process.env.NODE_ENV !== "production" || process.env.PGLITE_DIR) g.__db = createPglite();
    else {
      console.error("[db] DATABASE_URL が設定されていません");
      return Promise.reject(new DbUnavailableError("DATABASE_URL is not set"));
    }
    g.__db.catch(() => (g.__db = undefined));
  }
  return g.__db;
}

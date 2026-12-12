import "server-only";

// DATABASE_URL があれば PostgreSQL に接続し、なければ組み込みの PGlite を使う
// どちらも同じSQL（$1 形式のプレースホルダ）で扱う

export type Query = <T = Record<string, unknown>>(sql: string, params?: unknown[]) => Promise<T[]>;

type Db = {
  query: Query;
  tx: <T>(fn: (q: Query) => Promise<T>) => Promise<T>;
};

const SCHEMA = `
create table if not exists events (
  id text primary key,
  admin_token_hash text not null unique,
  title text not null,
  description text not null default '',
  duration_minutes integer not null,
  timezone text not null,
  status text not null default 'open' check (status in ('open', 'confirmed')),
  confirmed_slot_id text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create table if not exists slots (
  id text primary key,
  event_id text not null references events(id) on delete cascade,
  start_at timestamptz not null,
  end_at timestamptz not null
);
create index if not exists slots_event_idx on slots (event_id, start_at);
create table if not exists participants (
  id text primary key,
  event_id text not null references events(id) on delete cascade,
  name text not null,
  email text,
  edit_token_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists participants_event_idx on participants (event_id, created_at);
create table if not exists answers (
  participant_id text not null references participants(id) on delete cascade,
  slot_id text not null references slots(id) on delete cascade,
  value text not null check (value in ('yes', 'maybe', 'no')),
  primary key (participant_id, slot_id)
);
`;

async function createPg(url: string): Promise<Db> {
  const { default: pg } = await import("pg");
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  await pool.query(SCHEMA);
  return {
    query: async (sql, params = []) => (await pool.query(sql, params)).rows,
    tx: async (fn) => {
      const client = await pool.connect();
      try {
        await client.query("begin");
        const r = await fn(async (sql, params = []) => (await client.query(sql, params)).rows);
        await client.query("commit");
        return r;
      } catch (e) {
        await client.query("rollback");
        throw e;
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

export function db(): Promise<Db> {
  if (!g.__db) {
    const url = process.env.DATABASE_URL;
    g.__db = url ? createPg(url) : createPglite();
    g.__db.catch(() => (g.__db = undefined));
  }
  return g.__db;
}

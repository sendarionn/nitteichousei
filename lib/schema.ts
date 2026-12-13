// テーブル定義（起動時に create table if not exists で適用）、旧データの移行、保存期間切れの削除SQL
// PostgreSQL と PGlite の双方で同じSQLを使う

export const SCHEMA = `
create table if not exists events (
  id text primary key,
  admin_token_hash text not null unique,
  title text not null,
  description text not null default '',
  duration_minutes integer not null,
  all_day boolean not null default false,
  timezone text not null,
  status text not null default 'open' check (status in ('open', 'confirmed')),
  confirmed_slot_id text,
  confirmed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists events_created_idx on events (created_at);
alter table events add column if not exists all_day boolean not null default false;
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
-- メール通知の廃止（2026-12-13）: 旧スキーマの participants.email を消去してから列を削除する
-- 列がなければ何もしない。他の列・イベント・回答は変更しない
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = current_schema() and table_name = 'participants' and column_name = 'email'
  ) then
    update participants set email = null where email is not null;
    alter table participants drop column if exists email;
  end if;
end $$;
`;

// $1: 保存日数。最終候補日（確定後は開催日）の終了から保存日数を過ぎたイベントを削除する（候補・参加者・回答は cascade で削除）
export const PURGE_SQL = `
  delete from events e
  where coalesce(
    (select s.end_at from slots s where s.id = e.confirmed_slot_id),
    (select max(s.end_at) from slots s where s.event_id = e.id),
    e.created_at
  ) < now() - make_interval(days => $1)`;

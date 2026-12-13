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
-- 匿名のイベント統計（stats_events）との対応。乱数でイベントIDとは無関係。イベント削除で対応は失われる
alter table events add column if not exists stats_id uuid;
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
-- 匿名の利用状況（日本時間の日付・指標・区分ごとの件数のみ。個人・イベントを特定する値は持たない）
create table if not exists stats_daily (
  day date not null,
  metric text not null,
  dim text not null default '',
  value bigint not null default 0,
  primary key (day, metric, dim)
);
-- 匿名のイベント統計（1イベント1行）。イベント削除・保存期間切れの後も統計の保存期間まで残す
-- イベントID・イベント名・説明・候補日時・参加者名・回答内容は持たない。作成日時は日付（日本時間）のみ
create table if not exists stats_events (
  id uuid primary key,
  created_day date not null,
  duration_minutes integer not null,
  all_day boolean not null,
  slots integer not null,
  voters integer not null,
  confirmed boolean not null,
  confirm_minutes integer
);
create index if not exists stats_events_day_idx on stats_events (created_day);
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

// 匿名のイベント統計を、イベントの現在の状態で作成・更新する（$1: イベントID）
// 投票者数は1件以上回答した参加者数。確定までの時間は分単位。stats_id のない旧イベントは対象外
export const STATS_EVENT_UPSERT_SQL = `
  insert into stats_events (id, created_day, duration_minutes, all_day, slots, voters, confirmed, confirm_minutes)
  select e.stats_id,
         (e.created_at at time zone 'Asia/Tokyo')::date,
         e.duration_minutes,
         e.all_day,
         (select count(*) from slots s where s.event_id = e.id)::int,
         (select count(distinct a.participant_id) from answers a join participants p on p.id = a.participant_id
           where p.event_id = e.id)::int,
         e.status = 'confirmed',
         case when e.status = 'confirmed' and e.confirmed_at is not null
              then greatest(0, floor(extract(epoch from (e.confirmed_at - e.created_at)) / 60))::int end
  from events e where e.id = $1 and e.stats_id is not null
  on conflict (id) do update set
    duration_minutes = excluded.duration_minutes, all_day = excluded.all_day, slots = excluded.slots,
    voters = excluded.voters, confirmed = excluded.confirmed, confirm_minutes = excluded.confirm_minutes`;

// $1: 保存日数。最終候補日（確定後は開催日）の終了から保存日数を過ぎたイベントを削除する（候補・参加者・回答は cascade で削除）
export const PURGE_SQL = `
  delete from events e
  where coalesce(
    (select s.end_at from slots s where s.id = e.confirmed_slot_id),
    (select max(s.end_at) from slots s where s.event_id = e.id),
    e.created_at
  ) < now() - make_interval(days => $1)`;

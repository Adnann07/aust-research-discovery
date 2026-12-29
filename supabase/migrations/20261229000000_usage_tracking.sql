-- Minimal, privacy-preserving usage tracking for AUST Research Discovery.
-- Raw student IDs are never stored: the Edge Function stores HMAC-SHA256(student_id, STUDENT_ID_HASH_SECRET).
-- All tables have RLS enabled with NO policies for anon/authenticated roles, so they are reachable
-- only through the Edge Function (service role). Records older than 7 days are purged daily.

create extension if not exists pg_cron;

create table if not exists public.student_usage (
  student_hash text primary key check (char_length(student_hash) = 64),
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  visit_days    int not null default 1,
  search_count  int not null default 0
);

create table if not exists public.usage_daily (
  day          date not null,
  student_hash text not null check (char_length(student_hash) = 64),
  searches     int not null default 0,
  primary key (day, student_hash)
);

create table if not exists public.topic_searches (
  id         bigint generated always as identity primary key,
  topic      text not null check (char_length(topic) between 1 and 60),
  mode       text not null default 'OR' check (mode in ('AND', 'OR')),
  created_at timestamptz not null default now()
);

create index if not exists topic_searches_created_idx on public.topic_searches (created_at);
create index if not exists student_usage_last_seen_idx on public.student_usage (last_seen_at);

alter table public.student_usage enable row level security;
alter table public.usage_daily enable row level security;
alter table public.topic_searches enable row level security;
revoke all on public.student_usage, public.usage_daily, public.topic_searches from anon, authenticated;

-- Atomic upsert used by the Edge Function.
create or replace function public.record_student_activity(p_hash text, p_search boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into student_usage as s (student_hash, search_count)
  values (p_hash, case when p_search then 1 else 0 end)
  on conflict (student_hash) do update
    set last_seen_at = now(),
        visit_days = s.visit_days + case when s.last_seen_at::date < now()::date then 1 else 0 end,
        search_count = s.search_count + case when p_search then 1 else 0 end;
  insert into usage_daily as d (day, student_hash, searches)
  values (current_date, p_hash, case when p_search then 1 else 0 end)
  on conflict (day, student_hash) do update set searches = d.searches + case when p_search then 1 else 0 end;
end;
$$;
revoke all on function public.record_student_activity(text, boolean) from public, anon, authenticated;

-- Aggregate-only statistics (no hashes returned).
create or replace function public.usage_summary()
returns json
language sql
security definer
set search_path = public
as $$
  select json_build_object(
    'unique_students_7d', (select count(*) from student_usage where last_seen_at > now() - interval '7 days'),
    'searches_7d', (select coalesce(sum(searches), 0) from usage_daily where day > current_date - 7),
    'active_today', (select count(*) from usage_daily where day = current_date),
    'daily', (select coalesce(json_agg(x order by x.day desc), '[]'::json) from (
        select day, count(*) as students, sum(searches) as searches from usage_daily
        where day > current_date - 7 group by day) x),
    'top_topics', (select coalesce(json_agg(t), '[]'::json) from (
        select lower(topic) as topic, count(*) as count from topic_searches
        where created_at > now() - interval '7 days' group by lower(topic)
        having count(*) >= 5 order by count(*) desc limit 20) t)
  );
$$;
revoke all on function public.usage_summary() from public, anon, authenticated;

create or replace function public.purge_old_usage()
returns void
language sql
security definer
set search_path = public
as $$
  delete from student_usage where last_seen_at < now() - interval '7 days';
  delete from usage_daily where day < current_date - 7;
  delete from topic_searches where created_at < now() - interval '7 days';
$$;
revoke all on function public.purge_old_usage() from public, anon, authenticated;

select cron.schedule('purge-old-usage', '17 3 * * *', $$select public.purge_old_usage()$$);

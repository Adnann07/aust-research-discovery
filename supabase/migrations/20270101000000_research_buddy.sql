-- Research Buddy Network: verified-student collaboration posts with public comments (no private messaging).
-- Kept separate from the anonymous usage-tracking tables (student_usage, usage_daily, topic_searches).

-- Settings -------------------------------------------------------------------------------------------
create table if not exists public.buddy_settings (
  key text primary key,
  value text not null
);
alter table public.buddy_settings enable row level security;
revoke all on public.buddy_settings from anon, authenticated;
insert into public.buddy_settings (key, value) values
  ('email_domain', 'aust.edu'),
  ('student_id_pattern', '^([0-9]{9}|[0-9]{11})$'),
  ('max_posts_per_hour', '5'),
  ('max_comments_per_10min', '20')
on conflict (key) do nothing;

create or replace function public.buddy_setting(k text) returns text
language sql stable security definer set search_path = public as
$$ select value from public.buddy_settings where key = k $$;
revoke all on function public.buddy_setting(text) from public, anon, authenticated;

-- Profiles -------------------------------------------------------------------------------------------
create table if not exists public.student_profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null check (char_length(full_name) between 2 and 120),
  department text not null check (char_length(department) between 2 and 80),
  academic_level text check (char_length(academic_level) <= 60),
  bio text check (char_length(bio) <= 1500),
  research_interests text[] not null default '{}',
  technical_skills text[] not null default '{}',
  research_experience text check (char_length(research_experience) <= 1500),
  topics_to_explore text[] not null default '{}',
  is_suspended boolean not null default false,
  is_moderator boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Private identity fields live in their own table, readable only by the owner.
create table if not exists public.student_private (
  id uuid primary key references public.student_profiles (id) on delete cascade,
  student_id text not null unique,
  institutional_email text not null unique,
  created_at timestamptz not null default now()
);
-- 9-digit IDs are the 11-digit form without the leading "20", so both forms must map to one account.
create unique index if not exists student_private_student_id_core on public.student_private (right(student_id, 9));

create or replace function public.is_verified_member() returns boolean
language sql stable security definer set search_path = public, auth as
$$
  select exists (
    select 1 from public.student_profiles p
    join public.student_private s on s.id = p.id
    join auth.users u on u.id = p.id
    where p.id = auth.uid() and not p.is_suspended and u.email_confirmed_at is not null
      and lower(u.email) = s.institutional_email
  )
$$;

-- Moderator powers need the profile flag plus a recent unlock with the admin password
-- (bcrypt hash stored out of band as buddy_settings.admin_password_hash).
create table if not exists public.moderator_unlocks (
  id uuid primary key references public.student_profiles(id) on delete cascade,
  unlocked_until timestamptz,
  failed_attempts int not null default 0,
  last_failed_at timestamptz
);
alter table public.moderator_unlocks enable row level security;
revoke all on public.moderator_unlocks from anon, authenticated;

create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (
    select 1 from public.student_profiles p join public.moderator_unlocks u on u.id = p.id
    where p.id = auth.uid() and p.is_moderator and not p.is_suspended and u.unlocked_until > now()
  ) $$;

-- Sign-up validation (Supabase Auth "before user created" hook) --------------------------------------
create or replace function public.buddy_email_allowed(email text) returns boolean
language sql stable security definer set search_path = public as
$$ select lower(trim(email)) ~ ('^[a-z0-9._%+-]+@' || replace(public.buddy_setting('email_domain'), '.', '\.') || '$') $$;

create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as
$$
declare
  email text := lower(trim(event -> 'user' ->> 'email'));
  meta jsonb := coalesce(event -> 'user' -> 'user_metadata', '{}'::jsonb);
  sid text := regexp_replace(coalesce(meta ->> 'student_id', ''), '[\s.\-_/]', '', 'g');
begin
  if email is null or not public.buddy_email_allowed(email) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400,
      'message', 'Use your AUST institutional email address (@' || public.buddy_setting('email_domain') || ').'));
  end if;
  if sid !~ public.buddy_setting('student_id_pattern') then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Enter a valid AUST student ID.'));
  end if;
  if char_length(trim(coalesce(meta ->> 'full_name', ''))) < 2 or char_length(trim(coalesce(meta ->> 'department', ''))) < 2 then
    return jsonb_build_object('error', jsonb_build_object('http_code', 400, 'message', 'Full name and department are required.'));
  end if;
  if exists (select 1 from public.student_private where right(student_id, 9) = right(sid, 9) or institutional_email = email) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 409, 'message', 'This student ID or email is already registered.'));
  end if;
  return '{}'::jsonb;
end
$$;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant select on public.buddy_settings, public.student_private to supabase_auth_admin;
grant execute on function public.buddy_setting(text), public.buddy_email_allowed(text) to supabase_auth_admin;

-- Second line of defence if the hook is ever disabled: reject the row itself.
create or replace function public.guard_auth_user_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if (new.raw_user_meta_data ? 'student_id') and not public.buddy_email_allowed(new.email) then
    raise exception 'email domain not allowed';
  end if;
  return new;
end
$$;
drop trigger if exists buddy_guard_auth_user_insert on auth.users;
create trigger buddy_guard_auth_user_insert before insert on auth.users
  for each row execute function public.guard_auth_user_insert();

-- Profile rows are created only once the email is verified, from the sign-up metadata.
create or replace function public.create_profile_on_verify() returns trigger
language plpgsql security definer set search_path = public as
$$
declare
  meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  sid text := regexp_replace(coalesce(meta ->> 'student_id', ''), '[\s.\-_/]', '', 'g');
begin
  if new.email_confirmed_at is null or not (meta ? 'student_id') then return new; end if;
  if exists (select 1 from public.student_profiles where id = new.id) then return new; end if;
  if not public.buddy_email_allowed(new.email) or sid !~ public.buddy_setting('student_id_pattern') then
    raise exception 'registration details are invalid';
  end if;
  insert into public.student_profiles (id, full_name, department, academic_level)
  values (new.id, left(trim(meta ->> 'full_name'), 120), left(trim(meta ->> 'department'), 80), nullif(left(trim(coalesce(meta ->> 'academic_level', '')), 60), ''));
  insert into public.student_private (id, student_id, institutional_email) values (new.id, sid, lower(new.email));
  return new;
end
$$;
drop trigger if exists buddy_profile_on_verify on auth.users;
create trigger buddy_profile_on_verify after insert or update of email_confirmed_at on auth.users
  for each row execute function public.create_profile_on_verify();

-- Categories -----------------------------------------------------------------------------------------
create table if not exists public.research_categories (
  id serial primary key,
  name text not null unique,
  slug text not null unique,
  description text,
  is_active boolean not null default true,
  sort_order int not null default 0
);
insert into public.research_categories (name, slug, sort_order) values
  ('Artificial Intelligence and Machine Learning', 'ai-ml', 1), ('Deep Learning', 'deep-learning', 2),
  ('Natural Language Processing', 'nlp', 3), ('Computer Vision', 'computer-vision', 4),
  ('Data Science and Analytics', 'data-science', 5), ('Cybersecurity', 'cybersecurity', 6),
  ('Blockchain and FinTech', 'blockchain-fintech', 7), ('Software Engineering', 'software-engineering', 8),
  ('Internet of Things', 'iot', 9), ('Robotics and Automation', 'robotics', 10),
  ('Human-Computer Interaction', 'hci', 11), ('Biomedical Engineering', 'biomedical', 12),
  ('Healthcare Technology', 'healthcare-tech', 13), ('Environmental Science', 'environmental-science', 14),
  ('Climate Change and Sustainability', 'climate-sustainability', 15), ('Civil Engineering', 'civil', 16),
  ('Electrical and Electronic Engineering', 'eee', 17), ('Mechanical Engineering', 'mechanical', 18),
  ('Textile Engineering', 'textile', 19), ('Architecture and Urban Planning', 'architecture', 20),
  ('Business, Management and Economics', 'business', 21), ('Social Sciences', 'social-sciences', 22),
  ('Interdisciplinary Research', 'interdisciplinary', 23), ('Other', 'other', 99)
on conflict (slug) do nothing;

-- Posts ----------------------------------------------------------------------------------------------
create table if not exists public.research_posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references public.student_profiles (id) on delete cascade,
  title text not null check (char_length(title) between 8 and 200),
  description text not null check (char_length(description) between 30 and 5000),
  investigation text not null check (char_length(investigation) between 10 and 3000),
  partner_requirements text not null check (char_length(partner_requirements) between 10 and 2000),
  categories text[] not null check (cardinality(categories) between 1 and 5),
  keywords text[] not null default '{}' check (cardinality(keywords) <= 15),
  methodology text check (char_length(methodology) <= 2000),
  required_skills text[] not null default '{}' check (cardinality(required_skills) <= 15),
  preferred_department text check (char_length(preferred_department) <= 80),
  collaborators_needed int check (collaborators_needed between 1 and 20),
  research_stage text check (research_stage in ('exploring', 'literature_review', 'dataset_collection', 'methodology',
    'model_development', 'experimentation', 'paper_writing', 'existing_project')),
  supervisor_status text check (supervisor_status in ('has_supervisor', 'seeking_supervisor', 'no_supervisor')),
  duration text check (char_length(duration) <= 80),
  notes text check (char_length(notes) <= 2000),
  collaboration_status text not null default 'looking'
    check (collaboration_status in ('looking', 'ongoing', 'found', 'closed')),
  interest_count int not null default 0,
  comment_count int not null default 0,
  is_removed boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  search tsvector
);
create or replace function public.research_posts_search_vector() returns trigger language plpgsql as
$$
begin
  new.search :=
    setweight(to_tsvector('english', new.title), 'A') ||
    setweight(to_tsvector('english', array_to_string(new.keywords, ' ') || ' ' || array_to_string(new.required_skills, ' ')), 'B') ||
    setweight(to_tsvector('english', new.description || ' ' || new.investigation || ' ' || new.partner_requirements || ' ' || coalesce(new.methodology, '')), 'C');
  return new;
end
$$;
drop trigger if exists research_posts_search on public.research_posts;
create trigger research_posts_search before insert or update of title, keywords, required_skills, description, investigation,
  partner_requirements, methodology on public.research_posts for each row execute function public.research_posts_search_vector();
create index if not exists research_posts_search_idx on public.research_posts using gin (search);
create index if not exists research_posts_categories_idx on public.research_posts using gin (categories);
create index if not exists research_posts_created_idx on public.research_posts (created_at desc);
create index if not exists research_posts_author_idx on public.research_posts (author_id);

create table if not exists public.research_interests (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.research_posts (id) on delete cascade,
  student_id uuid not null default auth.uid() references public.student_profiles (id) on delete cascade,
  note text check (char_length(note) <= 500),
  created_at timestamptz not null default now(),
  unique (post_id, student_id)
);
create index if not exists research_interests_student_idx on public.research_interests (student_id);

create table if not exists public.research_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.research_posts (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.student_profiles (id) on delete cascade,
  parent_comment_id uuid references public.research_comments (id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 3000),
  is_hidden boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists research_comments_post_idx on public.research_comments (post_id, created_at);

create table if not exists public.content_reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references public.student_profiles (id) on delete cascade,
  post_id uuid references public.research_posts (id) on delete cascade,
  comment_id uuid references public.research_comments (id) on delete cascade,
  reason text not null check (char_length(reason) between 5 and 1000),
  status text not null default 'open' check (status in ('open', 'resolved', 'dismissed')),
  created_at timestamptz not null default now(),
  check ((post_id is null) <> (comment_id is null))
);
create unique index if not exists content_reports_once on public.content_reports (reporter_id, coalesce(post_id, comment_id));

-- Integrity, counters, rate limits ------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as
$$
begin
  if to_jsonb(new) - 'interest_count' - 'comment_count' - 'updated_at' is distinct from to_jsonb(old) - 'interest_count' - 'comment_count' - 'updated_at' then
    new.updated_at := now();
  end if;
  return new;
end
$$;
drop trigger if exists touch_profiles on public.student_profiles;
create trigger touch_profiles before update on public.student_profiles for each row execute function public.touch_updated_at();
drop trigger if exists touch_posts on public.research_posts;
create trigger touch_posts before update on public.research_posts for each row execute function public.touch_updated_at();
drop trigger if exists touch_comments on public.research_comments;
create trigger touch_comments before update on public.research_comments for each row execute function public.touch_updated_at();

create or replace function public.check_post_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if (select count(*) from public.research_posts where author_id = new.author_id and created_at > now() - interval '1 hour')
     >= public.buddy_setting('max_posts_per_hour')::int then
    raise exception 'Post limit reached. Please wait before publishing another idea.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.research_posts where author_id = new.author_id and lower(title) = lower(new.title)
             and created_at > now() - interval '1 day') then
    raise exception 'You already published a post with this title today.' using errcode = 'P0001';
  end if;
  if exists (select 1 from unnest(new.categories) c where c not in (select slug from public.research_categories where is_active)) then
    raise exception 'Unknown research category.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists check_post_insert on public.research_posts;
create trigger check_post_insert before insert on public.research_posts for each row execute function public.check_post_insert();

create or replace function public.check_comment_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
declare parent_post uuid; parent_parent uuid;
begin
  if (select count(*) from public.research_comments where author_id = new.author_id and created_at > now() - interval '10 minutes')
     >= public.buddy_setting('max_comments_per_10min')::int then
    raise exception 'You are commenting too quickly. Please wait a few minutes.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.research_comments where author_id = new.author_id and post_id = new.post_id
             and content = new.content and created_at > now() - interval '5 minutes') then
    raise exception 'Duplicate comment.' using errcode = 'P0001';
  end if;
  if new.parent_comment_id is not null then
    select post_id, parent_comment_id into parent_post, parent_parent from public.research_comments where id = new.parent_comment_id;
    if parent_post is distinct from new.post_id or parent_parent is not null then
      raise exception 'Replies can only be one level deep on the same post.' using errcode = 'P0001';
    end if;
  end if;
  if (select collaboration_status = 'closed' or is_removed from public.research_posts where id = new.post_id) then
    raise exception 'This post is closed for discussion.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists check_comment_insert on public.research_comments;
create trigger check_comment_insert before insert on public.research_comments for each row execute function public.check_comment_insert();

create or replace function public.check_interest_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if (select author_id from public.research_posts where id = new.post_id) = new.student_id then
    raise exception 'You cannot express interest in your own post.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists check_interest_insert on public.research_interests;
create trigger check_interest_insert before insert on public.research_interests for each row execute function public.check_interest_insert();

create or replace function public.refresh_post_counts() returns trigger
language plpgsql security definer set search_path = public as
$$
declare pid uuid := coalesce(new.post_id, old.post_id);
begin
  update public.research_posts set
    interest_count = (select count(*) from public.research_interests where post_id = pid),
    comment_count = (select count(*) from public.research_comments where post_id = pid and not is_hidden)
  where id = pid;
  return null;
end
$$;
drop trigger if exists count_interests on public.research_interests;
create trigger count_interests after insert or delete on public.research_interests for each row execute function public.refresh_post_counts();
drop trigger if exists count_comments on public.research_comments;
create trigger count_comments after insert or delete or update of is_hidden on public.research_comments for each row execute function public.refresh_post_counts();

-- Row level security ---------------------------------------------------------------------------------
alter table public.student_profiles enable row level security;
alter table public.student_private enable row level security;
alter table public.research_categories enable row level security;
alter table public.research_posts enable row level security;
alter table public.research_interests enable row level security;
alter table public.research_comments enable row level security;
alter table public.content_reports enable row level security;

revoke all on public.student_profiles, public.student_private, public.research_categories, public.research_posts,
  public.research_interests, public.research_comments, public.content_reports from anon, authenticated;

grant select on public.student_profiles to authenticated;
grant update (full_name, department, academic_level, bio, research_interests, technical_skills, research_experience, topics_to_explore)
  on public.student_profiles to authenticated;
grant select on public.student_private to authenticated;
grant select, insert, update, delete on public.research_categories to authenticated;
grant select, delete on public.research_posts to authenticated;
grant insert (title, description, investigation, partner_requirements, categories, keywords, methodology, required_skills,
  preferred_department, collaborators_needed, research_stage, supervisor_status, duration, notes) on public.research_posts to authenticated;
grant update (title, description, investigation, partner_requirements, categories, keywords, methodology, required_skills,
  preferred_department, collaborators_needed, research_stage, supervisor_status, duration, notes, collaboration_status)
  on public.research_posts to authenticated;
grant select, delete on public.research_interests to authenticated;
grant insert (post_id, note) on public.research_interests to authenticated;
grant select, delete on public.research_comments to authenticated;
grant insert (post_id, parent_comment_id, content) on public.research_comments to authenticated;
grant update (content) on public.research_comments to authenticated;
grant select on public.content_reports to authenticated;
grant insert (post_id, comment_id, reason) on public.content_reports to authenticated;

create policy profiles_read on public.student_profiles for select to authenticated using (public.is_verified_member() or id = auth.uid());
create policy profiles_update_own on public.student_profiles for update to authenticated
  using (id = auth.uid() and public.is_verified_member()) with check (id = auth.uid());

create policy private_read_own on public.student_private for select to authenticated using (id = auth.uid());

create policy categories_read on public.research_categories for select to authenticated using (public.is_verified_member());
create policy categories_moderate on public.research_categories for all to authenticated
  using (public.is_moderator()) with check (public.is_moderator());

create policy posts_read on public.research_posts for select to authenticated
  using (public.is_verified_member() and (not is_removed or author_id = auth.uid() or public.is_moderator()));
create policy posts_insert on public.research_posts for insert to authenticated
  with check (author_id = auth.uid() and public.is_verified_member());
create policy posts_update_own on public.research_posts for update to authenticated
  using (author_id = auth.uid() and public.is_verified_member()) with check (author_id = auth.uid());
create policy posts_delete on public.research_posts for delete to authenticated
  using ((author_id = auth.uid() and public.is_verified_member()) or public.is_moderator());

create policy interests_read on public.research_interests for select to authenticated
  using (public.is_verified_member() and (student_id = auth.uid()
    or exists (select 1 from public.research_posts p where p.id = post_id and p.author_id = auth.uid())));
create policy interests_insert on public.research_interests for insert to authenticated
  with check (student_id = auth.uid() and public.is_verified_member()
    and exists (select 1 from public.research_posts p where p.id = post_id and not p.is_removed and p.collaboration_status <> 'closed'));
create policy interests_delete_own on public.research_interests for delete to authenticated using (student_id = auth.uid());

create policy comments_read on public.research_comments for select to authenticated
  using (public.is_verified_member()
    and exists (select 1 from public.research_posts p where p.id = post_id
      and (not p.is_removed or p.author_id = auth.uid() or public.is_moderator()))
    and (not is_hidden or author_id = auth.uid() or public.is_moderator()
      or exists (select 1 from public.research_posts p where p.id = post_id and p.author_id = auth.uid())));
create policy comments_insert on public.research_comments for insert to authenticated
  with check (author_id = auth.uid() and public.is_verified_member());
create policy comments_update_own on public.research_comments for update to authenticated
  using (author_id = auth.uid() and public.is_verified_member()) with check (author_id = auth.uid());
create policy comments_delete on public.research_comments for delete to authenticated
  using ((author_id = auth.uid() and public.is_verified_member()) or public.is_moderator());

create policy reports_insert on public.content_reports for insert to authenticated
  with check (reporter_id = auth.uid() and public.is_verified_member());
create policy reports_read on public.content_reports for select to authenticated using (reporter_id = auth.uid() or public.is_moderator());

-- Privileged actions (author / moderator) ------------------------------------------------------------
create or replace function public.set_comment_hidden(comment uuid, hidden boolean) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_verified_member() or not (public.is_moderator() or exists (
    select 1 from public.research_comments c join public.research_posts p on p.id = c.post_id
    where c.id = comment and p.author_id = auth.uid())) then
    raise exception 'Only the post author or a moderator can hide comments.' using errcode = '42501';
  end if;
  update public.research_comments set is_hidden = hidden where id = comment;
end
$$;

create or replace function public.moderate_post(post uuid, removed boolean) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  update public.research_posts set is_removed = removed where id = post;
end
$$;

create or replace function public.set_report_status(report uuid, new_status text) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  update public.content_reports set status = new_status where id = report;
end
$$;

create or replace function public.set_student_suspended(student uuid, suspended boolean) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  update public.student_profiles set is_suspended = suspended where id = student and not is_moderator;
end
$$;

-- Search: relevance first, then recency. Runs with the caller's rights, so RLS applies.
create or replace function public.search_research_posts(
  q text default null, cats text[] default null, departments text[] default null, stages text[] default null,
  statuses text[] default null, since timestamptz default null, lim int default 20, off int default 0
) returns setof public.research_posts
language sql stable security invoker set search_path = public as
$$
  select p.* from public.research_posts p
  left join public.student_profiles a on a.id = p.author_id
  where (q is null or q = '' or p.search @@ websearch_to_tsquery('english', q)
         or exists (select 1 from unnest(p.keywords || p.required_skills) k where k ilike '%' || q || '%')
         or p.preferred_department ilike '%' || q || '%' or a.department ilike '%' || q || '%')
    and (cats is null or p.categories && cats)
    and (departments is null or a.department = any (departments) or p.preferred_department = any (departments))
    and (stages is null or p.research_stage = any (stages))
    and (statuses is null or p.collaboration_status = any (statuses))
    and (since is null or p.created_at >= since)
    and not p.is_removed
  order by case when q is null or q = '' then 0 else ts_rank(p.search, websearch_to_tsquery('english', q)) end desc, p.created_at desc
  limit least(lim, 50) offset off
$$;

revoke execute on function public.set_comment_hidden(uuid, boolean), public.moderate_post(uuid, boolean),
  public.set_report_status(uuid, text), public.set_student_suspended(uuid, boolean),
  public.search_research_posts(text, text[], text[], text[], text[], timestamptz, int, int) from public, anon;
grant execute on function public.set_comment_hidden(uuid, boolean), public.moderate_post(uuid, boolean),
  public.set_report_status(uuid, text), public.set_student_suspended(uuid, boolean),
  public.search_research_posts(text, text[], text[], text[], text[], timestamptz, int, int) to authenticated;
revoke execute on function public.is_verified_member(), public.is_moderator(), public.buddy_email_allowed(text) from public, anon;
grant execute on function public.is_verified_member(), public.is_moderator() to authenticated;


create extension if not exists pgcrypto with schema extensions;

-- Returns the unlock expiry, or null for a wrong password. Five failures lock it for 15 minutes.
create or replace function public.unlock_moderation(password text) returns timestamptz
language plpgsql security definer set search_path = public, extensions as
$$
declare
  h text := public.buddy_setting('admin_password_hash');
  r public.moderator_unlocks;
  until timestamptz := now() + interval '8 hours';
begin
  if not public.is_verified_member() or not exists (
    select 1 from public.student_profiles where id = auth.uid() and is_moderator
  ) then
    raise exception 'Moderators only.' using errcode = '42501';
  end if;
  insert into public.moderator_unlocks (id) values (auth.uid()) on conflict (id) do nothing;
  select * into r from public.moderator_unlocks where id = auth.uid() for update;
  if r.failed_attempts >= 5 and r.last_failed_at > now() - interval '15 minutes' then
    raise exception 'Too many wrong attempts. Try again in 15 minutes.' using errcode = 'P0001';
  end if;
  if h is null or password is null or crypt(password, h) <> h then
    update public.moderator_unlocks
      set failed_attempts = case when last_failed_at > now() - interval '15 minutes' then failed_attempts + 1 else 1 end,
          last_failed_at = now()
      where id = auth.uid();
    return null;
  end if;
  update public.moderator_unlocks set unlocked_until = until, failed_attempts = 0 where id = auth.uid();
  return until;
end $$;

create or replace function public.lock_moderation() returns void
language sql security definer set search_path = public as
$$ update public.moderator_unlocks set unlocked_until = null where id = auth.uid() $$;

revoke execute on function public.unlock_moderation(text), public.lock_moderation() from public, anon;
grant execute on function public.unlock_moderation(text), public.lock_moderation() to authenticated;

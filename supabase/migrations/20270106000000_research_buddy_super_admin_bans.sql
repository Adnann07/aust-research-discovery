-- Research Buddy: permanent bans and a single super admin who grants or revokes moderator access.

-- Bans are keyed by email and student ID, so a banned student cannot come back with a fresh account.
create table if not exists public.buddy_bans (
  id uuid primary key default gen_random_uuid(),
  institutional_email text not null,
  student_id text,
  reason text,
  banned_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists buddy_bans_email_idx on public.buddy_bans (institutional_email);
alter table public.buddy_bans enable row level security;
revoke all on public.buddy_bans from anon, authenticated;
grant select on public.buddy_bans to supabase_auth_admin;

create or replace function public.buddy_is_banned(email text, sid text default null) returns boolean
language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.buddy_bans b
    where b.institutional_email = lower(trim(email))
       or (sid is not null and b.student_id is not null and right(b.student_id, 9) = right(sid, 9))
  )
$$;
revoke execute on function public.buddy_is_banned(text, text) from public, anon, authenticated;
grant execute on function public.buddy_is_banned(text, text) to supabase_auth_admin;

-- The super admin is whoever holds this email. With exactly one moderator today, that moderator becomes super admin;
-- otherwise set it with: update public.buddy_settings set value = '<email>' where key = 'super_admin_email';
insert into public.buddy_settings (key, value)
select 'super_admin_email', s.institutional_email
from public.student_profiles p join public.student_private s on s.id = p.id
where p.is_moderator and (select count(*) from public.student_profiles where is_moderator) = 1
on conflict (key) do nothing;
insert into public.buddy_settings (key, value) values ('super_admin_email', '') on conflict (key) do nothing;

create or replace function public.buddy_is_super_admin_user(uid uuid) returns boolean
language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.student_private s
    where s.id = uid and s.institutional_email = nullif(lower(trim(public.buddy_setting('super_admin_email'))), '')
  )
$$;
revoke execute on function public.buddy_is_super_admin_user(uuid) from public, anon, authenticated;

-- Super admin actions also need an unlocked moderation session.
create or replace function public.is_super_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select public.is_moderator() and public.buddy_is_super_admin_user(auth.uid()) $$;
revoke execute on function public.is_super_admin() from public, anon;
grant execute on function public.is_super_admin() to authenticated;

create or replace function public.hook_before_user_created(event jsonb) returns jsonb
language plpgsql security definer set search_path = public as
$$
declare
  u jsonb := coalesce(event -> 'user', '{}'::jsonb);
  email text := lower(trim(u ->> 'email'));
  meta jsonb := coalesce(u -> 'user_metadata', '{}'::jsonb);
  hd text := lower(meta -> 'custom_claims' ->> 'hd');
  reject jsonb := jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', public.buddy_unauthorized_message()));
begin
  if coalesce(u -> 'app_metadata' ->> 'provider', '') <> 'google' then return reject; end if;
  if email is null or not public.buddy_email_allowed(email) then return reject; end if;
  if coalesce(meta ->> 'email_verified', 'false') <> 'true' then return reject; end if;
  if hd is not null and hd <> public.buddy_setting('email_domain') then return reject; end if;
  if public.buddy_is_banned(email) then
    return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', 'This account has been banned from Research Buddy.'));
  end if;
  return '{}'::jsonb;
end
$$;

create or replace function public.is_verified_member() returns boolean
language sql stable security definer set search_path = public, auth as
$$
  select exists (
    select 1 from public.student_profiles p
    join public.student_private s on s.id = p.id
    join auth.users u on u.id = p.id
    where p.id = auth.uid() and not p.is_suspended and u.email_confirmed_at is not null
      and lower(u.email) = s.institutional_email
      and public.buddy_google_verified(p.id) and public.buddy_session_is_google()
      and not public.buddy_is_banned(s.institutional_email, s.student_id)
  )
$$;

-- Registration rejects banned emails and student IDs.
create or replace function public.buddy_assert_not_banned() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if public.buddy_is_banned(new.institutional_email, new.student_id) then
    raise exception 'This account has been banned from Research Buddy.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists student_private_not_banned on public.student_private;
create trigger student_private_not_banned before insert on public.student_private
  for each row execute function public.buddy_assert_not_banned();

-- Moderators may ban students; only the super admin may ban a moderator. Nobody can ban the super admin or themselves.
create or replace function public.ban_student(student uuid, reason text default null) returns void
language plpgsql security definer set search_path = public as
$$
declare
  s public.student_private;
  target_mod boolean;
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  if student = auth.uid() then raise exception 'You cannot ban yourself.' using errcode = 'P0001'; end if;
  if public.buddy_is_super_admin_user(student) then raise exception 'The super admin cannot be banned.' using errcode = 'P0001'; end if;
  select * into s from public.student_private where id = student;
  select is_moderator into target_mod from public.student_profiles where id = student for update;
  if s.id is null then raise exception 'Student not found.' using errcode = 'P0001'; end if;
  if target_mod and not public.is_super_admin() then
    raise exception 'Only the super admin can ban a moderator.' using errcode = '42501';
  end if;
  update public.student_profiles set is_suspended = true, is_moderator = false where id = student;
  delete from public.moderator_unlocks where id = student;
  if not public.buddy_is_banned(s.institutional_email, s.student_id) then
    insert into public.buddy_bans (institutional_email, student_id, reason, banned_by)
    values (s.institutional_email, s.student_id, nullif(trim(coalesce(reason, '')), ''), auth.uid());
  end if;
end
$$;

create or replace function public.unban_student(student uuid) returns void
language plpgsql security definer set search_path = public as
$$
declare
  s public.student_private;
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  select * into s from public.student_private where id = student;
  if s.id is null then raise exception 'Student not found.' using errcode = 'P0001'; end if;
  delete from public.buddy_bans b
  where b.institutional_email = s.institutional_email
     or (b.student_id is not null and right(b.student_id, 9) = right(s.student_id, 9));
  update public.student_profiles set is_suspended = false where id = student;
end
$$;

create or replace function public.set_student_moderator(student uuid, moderator boolean) returns void
language plpgsql security definer set search_path = public as
$$
begin
  if not public.is_super_admin() then raise exception 'Only the super admin can change moderators.' using errcode = '42501'; end if;
  if student = auth.uid() then raise exception 'You cannot change your own moderator access.' using errcode = 'P0001'; end if;
  if moderator and not exists (
    select 1 from public.student_profiles p join public.student_private s on s.id = p.id
    where p.id = student and not p.is_suspended and not public.buddy_is_banned(s.institutional_email, s.student_id)
  ) then
    raise exception 'Only active students can become moderators.' using errcode = 'P0001';
  end if;
  update public.student_profiles set is_moderator = moderator where id = student;
  if not moderator then delete from public.moderator_unlocks where id = student; end if;
end
$$;

-- Moderators need private details to identify who they are banning.
create or replace function public.admin_list_students(search text default null)
returns table (
  id uuid, full_name text, department text, institutional_email text, student_id text,
  is_moderator boolean, is_suspended boolean, is_banned boolean, is_super_admin boolean, created_at timestamptz
)
language plpgsql stable security definer set search_path = public as
$$
declare
  q text := nullif(trim(coalesce(search, '')), '');
  qd text := regexp_replace(coalesce(q, ''), '[\s.\-_/]', '', 'g');
begin
  if not public.is_moderator() then raise exception 'Moderators only.' using errcode = '42501'; end if;
  return query
    select p.id, p.full_name, p.department, s.institutional_email, s.student_id, p.is_moderator, p.is_suspended,
      public.buddy_is_banned(s.institutional_email, s.student_id), public.buddy_is_super_admin_user(p.id), p.created_at
    from public.student_profiles p join public.student_private s on s.id = p.id
    where q is null or p.full_name ilike '%' || q || '%' or s.institutional_email ilike '%' || q || '%' or (qd ~ '^[0-9]+$' and (s.student_id like '%' || qd || '%' or (length(qd) >= 9 and right(s.student_id, 9) = right(qd, 9))))
    order by p.is_moderator desc, p.created_at desc
    limit 50;
end
$$;

revoke execute on function public.ban_student(uuid, text), public.unban_student(uuid), public.set_student_moderator(uuid, boolean),
  public.admin_list_students(text) from public, anon;
grant execute on function public.ban_student(uuid, text), public.unban_student(uuid), public.set_student_moderator(uuid, boolean),
  public.admin_list_students(text) to authenticated;

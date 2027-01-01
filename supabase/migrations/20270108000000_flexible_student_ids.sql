-- Student IDs: any 1-19 digits (e.g. 00724105101019), not only the 9/11-digit AUST format.
-- Matching used right(id, 9), which would make different long IDs collide. IDs now match exactly, except that an
-- 11-digit "20YYSSDDNNN" ID still equals its 9-digit form so older IDs and bans keep working.

update public.buddy_settings set value = '^[0-9]{1,19}$' where key = 'student_id_pattern';

create or replace function public.buddy_sid_key(sid text) returns text
language sql immutable set search_path = public as
$$
  select case when sid ~ '^20[0-9]{9}$' then right(sid, 9) else sid end
$$;

drop index if exists public.student_private_student_id_core;
create unique index if not exists student_private_student_id_canonical on public.student_private (public.buddy_sid_key(student_id));

create or replace function public.buddy_is_banned(email text, sid text default null) returns boolean
language sql stable security definer set search_path = public as
$$
  select exists (
    select 1 from public.buddy_bans b
    where b.institutional_email = lower(trim(email))
       or (sid is not null and b.student_id is not null and public.buddy_sid_key(b.student_id) = public.buddy_sid_key(sid))
  )
$$;

create or replace function public.complete_buddy_registration(
  full_name text, student_id text, department text, academic_level text default null
) returns void
language plpgsql security definer set search_path = public, auth as
$$
declare
  uid uuid := auth.uid();
  email text;
  sid text := trim(coalesce(student_id, ''));
  nm text := trim(coalesce(full_name, ''));
  dept text := trim(coalesce(department, ''));
  lvl text := nullif(trim(coalesce(academic_level, '')), '');
begin
  if uid is null or not public.buddy_google_verified(uid) or not public.buddy_session_is_google() then
    raise exception '%', public.buddy_unauthorized_message() using errcode = 'P0001';
  end if;
  select lower(u.email) into email from auth.users u where u.id = uid;
  if exists (select 1 from public.student_profiles where id = uid) then
    raise exception 'You have already registered.' using errcode = 'P0001';
  end if;
  if char_length(nm) not between 2 and 120 then raise exception 'Enter your full name.' using errcode = 'P0001'; end if;
  if char_length(dept) not between 2 and 80 then raise exception 'Choose your department.' using errcode = 'P0001'; end if;
  if char_length(lvl) > 60 then raise exception 'Academic level is too long.' using errcode = 'P0001'; end if;
  if sid !~ public.buddy_setting('student_id_pattern') then
    raise exception 'Enter a valid AUST student ID (digits only, up to 19).' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.student_private s where public.buddy_sid_key(s.student_id) = public.buddy_sid_key(sid) or s.institutional_email = email) then
    raise exception 'This student ID or email is already registered.' using errcode = 'P0001';
  end if;
  insert into public.student_profiles (id, full_name, department, academic_level) values (uid, nm, dept, lvl);
  insert into public.student_private (id, student_id, institutional_email) values (uid, sid, email);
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
     or (b.student_id is not null and public.buddy_sid_key(b.student_id) = public.buddy_sid_key(s.student_id));
  update public.student_profiles set is_suspended = false where id = student;
end
$$;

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
    where q is null or p.full_name ilike '%' || q || '%' or s.institutional_email ilike '%' || q || '%'
       or (qd ~ '^[0-9]+$' and (s.student_id like '%' || qd || '%' or public.buddy_sid_key(s.student_id) = public.buddy_sid_key(qd)))
    order by p.is_moderator desc, p.created_at desc
    limit 50;
end
$$;

-- Research Buddy: Google sign-in (Supabase Auth, Google provider) replaces email + password.
-- Only Google accounts whose verified email is exactly @<email_domain> (aust.edu) can join. Existing accounts keep
-- their profile and content: Supabase links a Google sign-in to the existing user with the same verified email.

create or replace function public.buddy_unauthorized_message() returns text
language sql immutable as
$$ select 'Research Buddy is exclusively available to AUST students. Please sign in using your @aust.edu Google account.'::text $$;

-- New users may only be created through Google, with a verified address on the allowed domain.
-- (Users created with the service-role admin API do not pass through this hook.)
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
  return '{}'::jsonb;
end
$$;
grant execute on function public.hook_before_user_created(jsonb) to supabase_auth_admin;
revoke execute on function public.hook_before_user_created(jsonb) from public, anon, authenticated;
grant execute on function public.buddy_unauthorized_message() to supabase_auth_admin;

-- Second line of defence if the hook is ever disabled: no auth user outside the allowed domain.
create or replace function public.guard_auth_user_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if new.email is null or not public.buddy_email_allowed(new.email) then
    raise exception 'email domain not allowed';
  end if;
  return new;
end
$$;

-- True when the user signed in with a Google identity whose verified email is the account email on the allowed domain.
-- app_metadata.buddy_admin_verified (settable only with the service-role key) covers accounts verified by an admin
-- and the throwaway accounts of scripts/test-buddy-rls.mjs.
create or replace function public.buddy_google_verified(uid uuid) returns boolean
language sql stable security definer set search_path = public, auth as
$$
  select exists (
    select 1 from auth.users u
    where u.id = uid and u.email_confirmed_at is not null and public.buddy_email_allowed(u.email)
      and (
        coalesce(u.raw_app_meta_data ->> 'buddy_admin_verified', 'false') = 'true'
        or exists (
          select 1 from auth.identities i
          where i.user_id = u.id and i.provider = 'google'
            and coalesce(i.identity_data ->> 'email_verified', 'false') = 'true'
            and lower(i.identity_data ->> 'email') = lower(u.email)
            and coalesce(lower(i.identity_data -> 'custom_claims' ->> 'hd'), public.buddy_setting('email_domain'))
              = public.buddy_setting('email_domain')
        )
      )
  )
$$;
revoke execute on function public.buddy_google_verified(uuid) from public, anon, authenticated;

-- Linking Google must not upgrade sessions that signed in with a password before the mailbox owner proved ownership,
-- so the current session itself has to come from Google (JWT amr), except for service-role-verified test accounts.
create or replace function public.buddy_session_is_google() returns boolean
language sql stable security definer set search_path = public, auth as
$$
  select coalesce(auth.jwt() -> 'amr', '[]'::jsonb) @> '[{"method": "oauth"}]'::jsonb
    or exists (
      select 1 from auth.users u
      where u.id = auth.uid() and coalesce(u.raw_app_meta_data ->> 'buddy_admin_verified', 'false') = 'true'
    )
$$;
revoke execute on function public.buddy_session_is_google() from public, anon, authenticated;

-- Membership now also needs the Google check, so accounts created with an unconfirmed email + password get no access
-- until the owner signs in with the matching Google account.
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
  )
$$;

-- Moderation unlocks made from a password session must stop working too.
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as
$$ select public.is_verified_member() and exists (
    select 1 from public.student_profiles p join public.moderator_unlocks u on u.id = p.id
    where p.id = auth.uid() and p.is_moderator and not p.is_suspended and u.unlocked_until > now()
  ) $$;

-- Google accounts have no student details yet; the signed-in user supplies them once.
create or replace function public.complete_buddy_registration(
  full_name text, student_id text, department text, academic_level text default null
) returns void
language plpgsql security definer set search_path = public, auth as
$$
declare
  uid uuid := auth.uid();
  email text;
  sid text := regexp_replace(coalesce(student_id, ''), '[\s.\-_/]', '', 'g');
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
    raise exception 'Enter a valid AUST student ID.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.student_private s where right(s.student_id, 9) = right(sid, 9) or s.institutional_email = email) then
    raise exception 'This student ID or email is already registered.' using errcode = 'P0001';
  end if;
  insert into public.student_profiles (id, full_name, department, academic_level) values (uid, nm, dept, lvl);
  insert into public.student_private (id, student_id, institutional_email) values (uid, sid, email);
end
$$;
revoke execute on function public.complete_buddy_registration(text, text, text, text) from public, anon;
grant execute on function public.complete_buddy_registration(text, text, text, text) to authenticated;

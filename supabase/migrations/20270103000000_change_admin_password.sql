-- Lets an unlocked-capable moderator replace the shared admin password by proving the current one.
-- Wrong guesses count towards the same 5-per-15-minutes limit as unlock_moderation.
-- Returns false (and records the failed attempt) when the current password is wrong; raising would roll the counter back.
drop function if exists public.change_admin_password(text, text);
create function public.change_admin_password(current_password text, new_password text) returns boolean
language plpgsql security definer set search_path = public, extensions as
$$
declare
  h text := public.buddy_setting('admin_password_hash');
  r public.moderator_unlocks;
begin
  if not public.is_verified_member() or not exists (
    select 1 from public.student_profiles where id = auth.uid() and is_moderator
  ) then
    raise exception 'Moderators only.' using errcode = '42501';
  end if;
  if new_password is null or char_length(new_password) < 8 then
    raise exception 'The new admin password must be at least 8 characters.' using errcode = 'P0001';
  end if;
  insert into public.moderator_unlocks (id) values (auth.uid()) on conflict (id) do nothing;
  select * into r from public.moderator_unlocks where id = auth.uid() for update;
  if r.failed_attempts >= 5 and r.last_failed_at > now() - interval '15 minutes' then
    raise exception 'Too many wrong attempts. Try again in 15 minutes.' using errcode = 'P0001';
  end if;
  if h is null or current_password is null or crypt(current_password, h) <> h then
    update public.moderator_unlocks
      set failed_attempts = case when last_failed_at > now() - interval '15 minutes' then failed_attempts + 1 else 1 end,
          last_failed_at = now()
      where id = auth.uid();
    return false;
  end if;
  update public.buddy_settings set value = crypt(new_password, gen_salt('bf')) where key = 'admin_password_hash';
  update public.moderator_unlocks set failed_attempts = 0 where id = auth.uid();
  return true;
end $$;

revoke execute on function public.change_admin_password(text, text) from public, anon;
grant execute on function public.change_admin_password(text, text) to authenticated;

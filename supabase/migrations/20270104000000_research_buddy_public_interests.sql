-- Interested students are public on each post, and each interest has a public reply thread
-- where only the post author and that interested student can reply.

-- Interests: readable by everyone while the post is visible.
grant select on public.research_interests to anon;
drop policy if exists interests_read_public on public.research_interests;
create policy interests_read_public on public.research_interests for select to anon
  using (exists (select 1 from public.research_posts p where p.id = post_id and not p.is_removed));
drop policy if exists interests_read on public.research_interests;
create policy interests_read on public.research_interests for select to authenticated
  using (student_id = auth.uid() or exists (select 1 from public.research_posts p where p.id = post_id
    and (not p.is_removed or (p.author_id = auth.uid() and public.is_verified_member()) or public.is_moderator())));

-- Interested students' public card: name, department, level, research interests and skills.
grant select (research_interests, technical_skills) on public.student_profiles to anon;
drop policy if exists profiles_read_public on public.student_profiles;
create policy profiles_read_public on public.student_profiles for select to anon
  using (not is_suspended and (
    exists (select 1 from public.research_posts p where p.author_id = student_profiles.id and not p.is_removed)
    or exists (select 1 from public.research_comments c where c.author_id = student_profiles.id and not c.is_hidden)
    or exists (select 1 from public.research_interests i join public.research_posts p on p.id = i.post_id
      where i.student_id = student_profiles.id and not p.is_removed)));

-- Reply threads on interests ----------------------------------------------------------------------
create table if not exists public.research_interest_replies (
  id uuid primary key default gen_random_uuid(),
  interest_id uuid not null references public.research_interests (id) on delete cascade,
  author_id uuid not null default auth.uid() references public.student_profiles (id) on delete cascade,
  content text not null check (char_length(trim(content)) between 1 and 3000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists research_interest_replies_interest_idx on public.research_interest_replies (interest_id, created_at);

drop trigger if exists touch_interest_replies on public.research_interest_replies;
create trigger touch_interest_replies before update on public.research_interest_replies for each row execute function public.touch_updated_at();

create or replace function public.check_interest_reply_insert() returns trigger
language plpgsql security definer set search_path = public as
$$
begin
  if (select count(*) from public.research_interest_replies where author_id = new.author_id and created_at > now() - interval '10 minutes')
     >= public.buddy_setting('max_comments_per_10min')::int then
    raise exception 'You are replying too quickly. Please wait a few minutes.' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.research_interest_replies where author_id = new.author_id and interest_id = new.interest_id
             and content = new.content and created_at > now() - interval '5 minutes') then
    raise exception 'Duplicate reply.' using errcode = 'P0001';
  end if;
  if (select p.collaboration_status = 'closed' or p.is_removed from public.research_interests i
      join public.research_posts p on p.id = i.post_id where i.id = new.interest_id) then
    raise exception 'This post is closed for discussion.' using errcode = 'P0001';
  end if;
  return new;
end
$$;
drop trigger if exists check_interest_reply_insert on public.research_interest_replies;
create trigger check_interest_reply_insert before insert on public.research_interest_replies
  for each row execute function public.check_interest_reply_insert();

alter table public.research_interest_replies enable row level security;
revoke all on public.research_interest_replies from anon, authenticated;
grant select on public.research_interest_replies to anon;
grant select, delete on public.research_interest_replies to authenticated;
grant insert (interest_id, content) on public.research_interest_replies to authenticated;
grant update (content) on public.research_interest_replies to authenticated;

drop policy if exists interest_replies_read_public on public.research_interest_replies;
create policy interest_replies_read_public on public.research_interest_replies for select to anon
  using (exists (select 1 from public.research_interests i join public.research_posts p on p.id = i.post_id
    where i.id = interest_id and not p.is_removed));
drop policy if exists interest_replies_read on public.research_interest_replies;
create policy interest_replies_read on public.research_interest_replies for select to authenticated
  using (exists (select 1 from public.research_interests i join public.research_posts p on p.id = i.post_id
    where i.id = interest_id and (not p.is_removed or (p.author_id = auth.uid() and public.is_verified_member()) or public.is_moderator())));
-- Only the post author and the student who expressed this interest can reply.
drop policy if exists interest_replies_insert on public.research_interest_replies;
create policy interest_replies_insert on public.research_interest_replies for insert to authenticated
  with check (author_id = auth.uid() and public.is_verified_member() and exists (
    select 1 from public.research_interests i join public.research_posts p on p.id = i.post_id
    where i.id = interest_id and (i.student_id = auth.uid() or p.author_id = auth.uid())));
drop policy if exists interest_replies_update_own on public.research_interest_replies;
create policy interest_replies_update_own on public.research_interest_replies for update to authenticated
  using (author_id = auth.uid() and public.is_verified_member()) with check (author_id = auth.uid());
drop policy if exists interest_replies_delete on public.research_interest_replies;
create policy interest_replies_delete on public.research_interest_replies for delete to authenticated
  using ((author_id = auth.uid() and public.is_verified_member()) or public.is_moderator());

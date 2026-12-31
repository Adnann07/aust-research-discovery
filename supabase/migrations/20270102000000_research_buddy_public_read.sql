-- Research Buddy posts and their public discussion are readable without login; engaging still needs a verified member.
-- Posting is simplified: only a title and a free-text description are required.

alter table public.research_posts
  alter column investigation drop not null,
  alter column partner_requirements drop not null,
  alter column categories set default '{}',
  drop constraint if exists research_posts_title_check,
  drop constraint if exists research_posts_description_check,
  drop constraint if exists research_posts_categories_check,
  add constraint research_posts_title_check check (char_length(title) between 5 and 200),
  add constraint research_posts_description_check check (char_length(description) between 20 and 5000),
  add constraint research_posts_categories_check check (cardinality(categories) <= 5);

create or replace function public.research_posts_search_vector() returns trigger language plpgsql as
$$
begin
  new.search :=
    setweight(to_tsvector('english', new.title), 'A') ||
    setweight(to_tsvector('english', array_to_string(new.keywords, ' ') || ' ' || array_to_string(new.required_skills, ' ')), 'B') ||
    setweight(to_tsvector('english', concat_ws(' ', new.description, new.investigation, new.partner_requirements, new.methodology)), 'C');
  return new;
end
$$;

-- Anonymous visitors: active categories, non-removed posts, non-hidden comments on them, and author name/department only.
grant select on public.research_posts, public.research_comments, public.research_categories to anon;
grant select (id, full_name, department, academic_level) on public.student_profiles to anon;

drop policy if exists posts_read_public on public.research_posts;
create policy posts_read_public on public.research_posts for select to anon using (not is_removed);
drop policy if exists comments_read_public on public.research_comments;
create policy comments_read_public on public.research_comments for select to anon
  using (not is_hidden and exists (select 1 from public.research_posts p where p.id = post_id and not p.is_removed));
drop policy if exists categories_read_public on public.research_categories;
create policy categories_read_public on public.research_categories for select to anon using (is_active);

-- Signed-in users (verified or not) read the same public content.
drop policy if exists categories_read on public.research_categories;
create policy categories_read on public.research_categories for select to authenticated using (is_active or public.is_moderator());

grant execute on function public.search_research_posts(text, text[], text[], text[], text[], timestamptz, int, int) to anon;

-- Only people with visible public activity are listed for anonymous readers.
drop policy if exists profiles_read_public on public.student_profiles;
create policy profiles_read_public on public.student_profiles for select to anon
  using (not is_suspended and (
    exists (select 1 from public.research_posts p where p.author_id = student_profiles.id and not p.is_removed)
    or exists (select 1 from public.research_comments c where c.author_id = student_profiles.id and not c.is_hidden)));

-- Author exceptions (own removed post, hidden comments on own post) only apply to verified, non-suspended members.
drop policy if exists posts_read on public.research_posts;
create policy posts_read on public.research_posts for select to authenticated
  using (not is_removed or (author_id = auth.uid() and public.is_verified_member()) or public.is_moderator());
drop policy if exists comments_read on public.research_comments;
create policy comments_read on public.research_comments for select to authenticated
  using (exists (select 1 from public.research_posts p where p.id = post_id
      and (not p.is_removed or (p.author_id = auth.uid() and public.is_verified_member()) or public.is_moderator()))
    and (not is_hidden or author_id = auth.uid() or public.is_moderator()
      or (public.is_verified_member() and exists (select 1 from public.research_posts p where p.id = post_id and p.author_id = auth.uid()))));

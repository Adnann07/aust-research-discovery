# AUST Research Discovery

A frontend-only research discovery platform for **Ahsanullah University of Science and Technology (AUST)**. Students search one or more research topics and get AUST faculty members ranked by evidence from their **stated research interests**, **publications** and **AIRG/ASRG projects**, across every department, with links to official profiles and original publications.

All research data is real, collected from public pages on [aust.edu](https://www.aust.edu) and enriched with [OpenAlex](https://openalex.org) / [Crossref](https://www.crossref.org) metadata. It is stored as static JSON in `public/data/` and refreshed weekly by GitHub Actions. No backend server is involved in searching.

## Architecture

```
GitHub Actions (weekly / manual)
  └─ scraper/run_scraper.py ──► public/data/*.json ──► commit ──► Vercel deploy
                                                        │
Browser (React + Vite)                                  │
  ├─ loads JSON once, searches locally (Fuse.js + taxonomy scoring)
  └─ student ID ──► Supabase Edge Function `track-usage` (HMAC hash, 7-day retention)
```

| Layer | Tech |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, shadcn/ui (Radix), Lucide |
| Search | Fuse.js (fuzzy), hierarchical research taxonomy (119 concepts, synonyms, parent/child, related), configurable weights in `src/lib/searchConfig.ts` |
| Data pipeline | Python 3.10+, Requests, BeautifulSoup4, lxml, standard library |
| Storage | `public/data/*.json` |
| Usage tracking | Supabase (Postgres + RLS + Edge Function) |
| Automation | `.github/workflows/update-research-data.yml`, `.github/workflows/ci.yml` |
| Hosting | Vercel (`vercel.json`) |

## Datasets (`public/data/`)

| File | Contents |
| --- | --- |
| `departments.json` | Departments, directory URLs, faculty counts, directory status |
| `faculty.json` | Name, designation, email, profile URL, interests, education, achievements, ORCID/Scholar links, publication/project IDs, inferred topics, provenance timestamps |
| `publications.json` | Title, authors, venue, year, type, DOI/URL, abstract (if available from metadata APIs), linked faculty, `verification` (`official` / `external` / `manual`), sources |
| `airg_projects.json` | AIRG + ASRG projects: ID, title, round, award date, duration, budget, investigators (with roles and faculty links), expected outcomes, status (only when derivable) |
| `research_keywords.json` | Taxonomy concepts with aliases, hierarchy and usage counts |
| `research_relationships.json` | Faculty ↔ concept evidence (interests, publication IDs, project IDs) |
| `dataset_metadata.json` | Last successful sync, counts, change summary, errors, limitations |

### Data accuracy rules
* Nothing is invented: empty fields stay empty.
* External papers are linked to a faculty member only via the ORCID iD on their AUST profile, or an exact full-name match with a **unique** AUST-affiliated OpenAlex author **and** AUST in the paper's affiliation list. Similar names alone are never used.
* RPO/AIRG investigators are linked by official `@aust.edu` email first, then exact name (+department); ambiguous names are flagged in `scraper/logs/last_run_report.json` (`review_flags`).
* Every record keeps its original source URL; administrators can add verified records or exclusions in `scraper/manual/overrides.json`.

## Running locally

```bash
npm install
pip install -r scraper/requirements.txt
npm run scrape          # full crawl (≈ 30–60 min the first time; cached afterwards)
npm run validate:data
npm run dev
```

Useful scraper flags: `--skip-enrichment`, `--dry-run`, `--offline` (cache only), `--departments CSE EEE`.
Environment: `OPENALEX_API_KEY` (optional, free key raises the daily quota), `SCRAPER_CONTACT_EMAIL`, `ENABLE_SEMANTIC_SCHOLAR=1`, `AUST_DELAY` (seconds between AUST requests, default 1).

### Tests

```bash
python -m pytest scraper/tests -q   # parsers (real saved AUST pages), dedup, matching, change detection, validation, failure preservation
npm test                            # student session logic + search over the real dataset (12 benchmark topics, AND/OR, typos, filters)
npm run lint && npm run build
```

## Synchronisation safety

`run_scraper.py` never writes directly over the live data:
1. Department directories are discovered from the sitemap; departments/profiles that fail keep their previous records.
2. Records are normalised, deduplicated (DOI / normalised title), linked and keyword-indexed.
3. Change detection uses content hashes; unchanged records keep their timestamps, so **no commit happens when nothing changed**.
4. Validation checks required fields, duplicate IDs, referential integrity, minimum counts and **mass deletions** (>15 % faculty/publications, >10 % projects). On failure the script exits with code 2 and `public/data` is untouched.
5. Files are written to `scraper/.staging`, re-parsed, then swapped in atomically.

The workflow runs weekly (Fri 20:00 UTC) and on **Run workflow** (`workflow_dispatch`), runs tests and a build, and commits `public/data` only if it changed. Vercel redeploys on that commit. The super admin can also start it from the **Research data sync** card on `/buddy/moderation`: `api/data-sync.ts` (a Vercel function) checks `is_super_admin()` with the caller's Supabase session, then dispatches the workflow using `GITHUB_DISPATCH_TOKEN`, a fine-grained token with **Actions: read and write** on this repository only, set as a Vercel environment variable.

## Supabase usage tracking (optional)

Privacy model: the browser keeps the student ID in `localStorage` for 7 days. It is sent once over HTTPS to the `track-usage` Edge Function, which stores only `HMAC-SHA256(id, STUDENT_ID_HASH_SECRET)`. Tables have RLS enabled with no anon policies; a daily `pg_cron` job deletes anything older than 7 days. The admin page (`/admin`) shows aggregates only and requires a server-checked key.

```bash
supabase link --project-ref <ref>
supabase db push                                   # applies supabase/migrations
supabase secrets set STUDENT_ID_HASH_SECRET=$(openssl rand -hex 32) ADMIN_DASHBOARD_KEY=<choose> ALLOWED_ORIGINS=https://<your-app>.vercel.app
supabase functions deploy track-usage --no-verify-jwt
```

Then set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (public anon key only) in Vercel. Without them the app works normally and simply skips tracking.

## Research Buddy Network (`/buddy`)

Verified AUST students can publish research ideas, express interest, and discuss them in public comment threads. There is deliberately no private messaging. Everything else in the app stays public and needs no login.

* **Access:** the feed, topics, posts, their public comments and interested students (with each interest's reply thread) are readable without login (anon RLS policies; profiles expose only name, department, level, research interests and skills). Only the post author and the interested student can reply in an interest thread. Posting, commenting, interest, reports and profiles need a verified member. A post needs only a title and a free-text description; topics and keywords are optional.
* **Auth:** Google sign-in through Supabase Auth (PKCE flow). There is no password form, so the site never handles a student's password. Only Google accounts whose verified email is exactly `@aust.edu` can join, enforced in the database: the before-user-created hook `hook_before_user_created` rejects new users that are not Google, not on the domain or not `email_verified`; a trigger on `auth.users` rejects any other domain; and `is_verified_member()` requires `buddy_google_verified()` (a Google identity whose verified email equals the account email). After the first Google sign-in the student enters name, student ID, department and level once via `complete_buddy_registration`, which creates `student_profiles` plus the owner-only `student_private`. Accounts created earlier with email + password keep their profile and content: Supabase links the Google identity to the existing user with the same email, and until then they have no write access.
* **Settings:** the `buddy_settings` table holds `email_domain`, `student_id_pattern`, rate limits and `admin_password_hash` (bcrypt; set with `extensions.crypt(pw, extensions.gen_salt('bf'))`, never committed). Moderator powers need `student_profiles.is_moderator` plus an 8-hour unlock with that admin password on the Moderation page (rotate it by updating `admin_password_hash` in the SQL editor); mirror the first two in `VITE_STUDENT_EMAIL_DOMAIN` / `VITE_STUDENT_ID_PATTERN` for client-side messages.
* **Security:** every table has RLS; access requires a confirmed, non-suspended profile (`is_verified_member()`). Column grants stop users changing authorship, moderation flags or their student ID. Triggers rate-limit posts and comments, block duplicates and limit replies to one level.
* **Moderation:** the super admin is the account whose email is `buddy_settings.super_admin_email` (the migration sets it to the only existing moderator). On `/buddy/moderation` the super admin can make or remove moderators (`set_student_moderator`); moderators handle reports and categories, remove posts and ban students (`ban_student` / `unban_student`). A ban records the email and student ID in `buddy_bans`, so the student cannot post, comment or register again. Only the super admin can ban a moderator, and nobody can ban the super admin. Post authors can hide comments on their own posts.
* **Supabase Auth settings:** enable the Google provider (Authentication → Sign In / Providers → Google) with a Google Cloud OAuth "Web application" client whose authorized redirect URI is `https://<project-ref>.supabase.co/auth/v1/callback`; the client secret lives only in Supabase. Enable the before-user-created hook (`pg-functions://postgres/public/hook_before_user_created`), set the Site URL to the Vercel domain and add `https://<domain>/buddy/auth` to the redirect allow list.
* **Tests:** `node scripts/test-buddy-rls.mjs` (needs `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) creates throwaway accounts (marked `app_metadata.buddy_admin_verified`, settable only with the service-role key), checks sign-up rules, RLS, privacy, moderation and rate limits, then deletes them.

## Deploying to Vercel

Import the GitHub repository in Vercel (framework preset **Vite**) or run `npx vercel --prod`. `vercel.json` configures SPA rewrites and caching for `/data/*`.

## Known limitations

* Abstracts are only shown when OpenAlex/Crossref provide them; AUST pages do not publish abstracts.
* Profiles without listed research interests are matched only through publications/projects.

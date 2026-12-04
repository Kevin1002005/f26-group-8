# ScoutSearch

**A job board for high school and college students: internships, co-ops, research positions, and pre-college programs in one accessible place.**

ScoutSearch collects openings from company job boards, government sources, and community-maintained lists. It then helps each student find the ones they can apply to, ranked against their profile and resume. Most job boards and college career sites leave high school students out; ScoutSearch is built for them as much as for college students.

Accessibility is a requirement: every page targets [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/).

ScoutSearch is built by Group 8 of Oasis @ Northeastern, Fall 2026.

## Contents

- [Features](#features)
- [Tech stack](#tech-stack)
- [Architecture](#architecture)
- [Repository layout](#repository-layout)
- [Getting started](#getting-started)
- [Scripts](#scripts)
- [Testing](#testing)
- [API reference](#api-reference)
- [Job importer](#job-importer)
- [How student data is stored](#how-student-data-is-stored)
- [Privacy and legal pages](#privacy-and-legal-pages)
- [Deployment](#deployment)
- [Project documentation](#project-documentation)
- [Contributing](#contributing)
- [Credits and license](#credits-and-license)

## Features

### For students

- **Opportunities** (`/discovery`): real listings with search and filters for major, eligibility, location, pay, posting date, deadline, keywords, and hidden companies. High school and college students each get their own view, and high school programs can be filtered by grade, age, and cost.
- **Best fit** and **Picked for you**: listings ranked against the student's profile and resume, with the reasons shown, plus a **Can I apply?** checklist on each listing.
- **Search the web**: an optional AI search that finds more postings and keeps only the ones it can confirm on the hiring company's own job board.
- **New since your last visit**: marks listings added since the student last looked.
- **Application tracker** (`/applications`): saved jobs from ScoutSearch or any other site, with notes.
- **Resume builder** (`/resume`): up to five resumes per student, printable to PDF.
- **Welcome guide** and **My info** (`/welcome`, `/my-info`): a short onboarding flow and a private profile that powers matching.
- **Settings** (`/settings`): appearance and accessibility options, **Download my data**, and **Delete my account**.

### Accounts and privacy

- Sign in with email and password or with Google (Supabase Auth), with password reset.
- Guests can browse Opportunities without an account.
- Profiles, resumes, and the tracker are saved to the account and synced across devices.
- No cookies, analytics, ads, or trackers. Fonts are self-hosted.

### For employers (API only)

Students can request an employer account, then post and manage jobs. New posts stay hidden until an admin verifies the company. The API and its tests are done; the employer pages in the frontend are not built yet.

> [!NOTE]
> The Feed, Network, Messages, and public Profile pages were removed in November 2026, along with everything posted to the Feed. `/profile` and `/editprofile` now redirect to My info, and `/feed` redirects to Opportunities.

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | React 19, Vite 8, React Router 8, Tailwind CSS 4, supabase-js |
| Backend | Node.js 22+, Express 5, TypeScript (ES modules, run directly with `tsx`, no build step) |
| Database and auth | Supabase: Postgres with row-level security, and Supabase Auth |
| Hosting | Vercel (frontend), Render (backend), GitHub Actions (scheduled job imports) |
| AI (optional) | Google Gemini for job tagging and web search (Groq also works for tagging) |

## Architecture

```text
                      ┌──────────────────────┐
  Browser ──pages───► │ Vercel: React app    │
     │                └──────────┬───────────┘
     │                           │ /api/* (rewrite)
     │                           ▼
     │                ┌──────────────────────┐        ┌──────────────────────┐
     │                │ Render: Express API  │ ─────► │ Supabase             │
     │                └──────────────────────┘        │  Postgres + Auth     │
     └──────────── log in, get a token ─────────────► │                      │
                                                      └──────────────────────┘
                                                                 ▲
                      GitHub Actions: job importer ──────────────┘
```

- **One origin.** The frontend is a static React app on Vercel. Vercel passes every `/api/*` request to the Express API on Render, so the browser only ever talks to the site's own address. That means no CORS setup and a strict Content-Security-Policy. In development, Vite's proxy does the same job.
- **Authentication.** The browser logs in through Supabase Auth and sends the access token as an `Authorization: Bearer` header. `authenticateToken` (`backend/src/middleware.ts`) checks the token on every protected route. `requireRole` looks up the account's role in the `profiles` table on every request, so removing a role takes effect immediately.
- **Data access.** Only the API holds the Supabase secret key. Row-level security is on for every table, so the publishable key in the browser can't read or write app data directly.
- **Safe responses.** API responses are sent with `Cache-Control: no-store`, so a shared computer's browser never keeps a copy of someone's data. Errors return generic messages, and the `X-Powered-By` header is turned off.
- **Imports run separately.** GitHub Actions runs the job importer on a schedule and writes straight to Supabase, so imports never use the web server's memory.

## Repository layout

```text
.
├── backend/
│   ├── src/
│   │   ├── app.ts                Server entry: middleware, routers, error handler (port 3000)
│   │   ├── middleware.ts         authenticateToken and requireRole
│   │   ├── db.ts                 Shared Supabase client
│   │   ├── auth.ts               /api/auth: your account and employer requests
│   │   ├── jobs.ts               /api/jobs: listings, matching, refresh, employer routes
│   │   ├── applications.ts       /api/applications
│   │   ├── resumes.ts            /api/resumes
│   │   ├── student-profile.ts    /api/student-profile
│   │   ├── account.ts            /api/account: data export and account deletion
│   │   ├── web-search.ts         /api/web-search
│   │   ├── fit.ts, picks.ts      Best fit scoring and Picked for you
│   │   ├── ai-tags.ts            AI tagging of job posts
│   │   ├── import-jobs.ts        Job importer entry point (import-runner.ts lists the sources)
│   │   ├── job-sources/          One file per job source, plus found-boards.json
│   │   └── *.test.ts             Tests (node:test, run against a fake Supabase)
│   ├── sql/                      Database schema, run in the Supabase SQL Editor
│   ├── data/                     US cities and towns list for location search (Census data)
│   ├── plans.md                  Backend task list and API contract
│   └── secrets.env.example       Template for backend/secrets.env
├── frontend/
│   ├── src/
│   │   ├── App.jsx               Routes
│   │   ├── pages/                One component per page
│   │   ├── components/           Shared components
│   │   ├── data/                 Client-side data helpers (profile, tracker, legal facts)
│   │   └── index.css             All styles (Tailwind is loaded here)
│   ├── public/                   Static files, self-hosted fonts, licenses
│   ├── vercel.json               /api rewrite and security headers
│   ├── vite.config.js            Dev proxy and build settings
│   └── plans.md                  Frontend task list
├── .github/workflows/            Scheduled job import
├── DESIGN.md                     Design system
└── PRODUCT.md                    Product brief
```

The `package.json` and `package-lock.json` at the root of the repo are leftovers and aren't used. Run every command from `backend/` or `frontend/`.

## Getting started

### Prerequisites

- Node.js 22 or newer, and npm
- Access to the team's Supabase project, or a free Supabase project of your own

### 1. Install dependencies

```bash
git clone https://github.com/Oasis-NEU/f26-group-8.git
cd f26-group-8
cd backend && npm install
cd ../frontend && npm install
```

### 2. Set up the database

In Supabase, open **SQL Editor** and run each file in `backend/sql/`, in this order. Every file is safe to run more than once. When a file changes in a pull, run it again to apply the new steps.

| Order | File | What it sets up |
|---|---|---|
| 1 | `profiles.sql` | One row per login, used by `/api/auth/me` |
| 2 | `jobs.sql` | Job listings, refresh status, and AI tags |
| 3 | `roles.sql` | Student, employer, and admin roles, and the `verify_employer` function |
| 4 | `applications.sql` | The Application tracker (needs `jobs.sql` first) |
| 5 | `resumes.sql` | Saved resumes |
| 6 | `student_profiles.sql` | The welcome guide and My info |

`drop-old-users.sql` is not part of setup. It's a one-time cleanup that drops the `public.users` table used by the old password login (see [Deployment](#5-security-checklist)).

A project that once ran the old `feed.sql` still has `posts`, `post_comments`, `post_likes`, and `follows` tables. Nothing uses them anymore, so they can be dropped.

### 3. Configure Supabase Auth

- **Authentication → URL Configuration:** set the Site URL to `http://localhost:5173` and add `http://localhost:5173/**` as a redirect URL.
- **Authentication → Sign In / Providers:** turn on Email, and keep **Confirm email** on. Google is optional.

### 4. Add environment variables

Both files below are gitignored. Never commit them or share their values.

**`backend/secrets.env`:** copy `backend/secrets.env.example` to `backend/secrets.env` and fill it in. The example explains where to get each value.

| Variable | Required | Purpose |
|---|---|---|
| `SUPABASE_URL` | Yes | `https://<project-id>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Yes | The secret key (`sb_secret_...`). It bypasses row-level security, so it only ever lives on the server. |
| `USAJOBS_API_KEY`, `USAJOBS_EMAIL` | No | USAJOBS source |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | No | Adzuna source |
| `JSEARCH_API_KEY` or `OPENWEBNINJA_API_KEY` | No | JSearch source |
| `AI_API_KEY` | No | Google Gemini key for AI tags and Search the web |
| `AI_BASE_URL`, `AI_MODEL` | No | Use Groq instead of Gemini for AI tags |
| `AI_JOBS_PER_RUN` | No | New jobs tagged per run (default 100) |

**`frontend/.env.local`:**

| Variable | Purpose |
|---|---|
| `VITE_SUPABASE_URL` | The same project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The **publishable** key |

> [!WARNING]
> Vite copies every `VITE_` variable into the built site, where anyone can read it. Only the publishable key belongs in the frontend, never the secret key.

### 5. Run the app

In two terminals:

```bash
cd backend && npm run dev      # API on http://localhost:3000
cd frontend && npm run dev     # App on http://localhost:5173
```

Open http://localhost:5173. Vite forwards `/api/*` requests to the backend (`frontend/vite.config.js`).

### 6. Load jobs

A new database has no jobs. To import real listings:

```bash
cd backend && npm run import-jobs -- --skip-unset
```

`--skip-unset` leaves out any source whose key isn't set. See [Job importer](#job-importer) for details.

## Scripts

### Backend (`cd backend`)

| Command | What it does |
|---|---|
| `npm run dev` | Starts the API and restarts it on changes, reading `secrets.env` |
| `npm start` | Starts the API, reading `secrets.env` |
| `npm run start:host` | Starts the API using the host's environment variables (used on Render) |
| `npm test` | Runs the test suite |
| `npm run import-jobs` | Imports jobs from every source. Options: `-- --quick`, `-- --skip-unset` |
| `npm run tag-jobs` | Tags every untagged job with AI, to catch up after a backlog |
| `npm run find-boards` | Finds new company job boards and saves them to `found-boards.json` |

### Frontend (`cd frontend`)

| Command | What it does |
|---|---|
| `npm run dev` | Starts the dev server with hot reload |
| `npm run build` | Builds the production site into `dist/` |
| `npm run preview` | Serves the production build locally |
| `npm run lint` | Runs ESLint |

## Testing

Run all four checks before opening a pull request:

```bash
cd backend && npm test && npx tsc --noEmit
cd frontend && npm run lint && npm run build
```

Backend tests use Node's built-in test runner (`node:test`) through `tsx`. The route tests run the real Express routers against a local fake Supabase (`backend/src/fake-supabase.ts`), so they need no secrets and never touch the real database. There is no CI for these checks yet; the only GitHub Actions workflow is the job importer.

## API reference

Every route is under `/api` and returns JSON. Errors look like `{ "error": "<message>" }`. Protected routes need `Authorization: Bearer <Supabase access token>`. The full contract, with request and response shapes, is in [`backend/plans.md`](backend/plans.md).

**Access:** *Public* means no login. *Login* means any logged-in user. *Employer* and *Admin* are roles stored in `profiles`.

### Health

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/health` | Public | Returns `{ "ok": true }`. Also wakes the server and preloads the job list. |

### Account

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/auth/me` | Login | Your profile and role. Created on the first call. |
| POST | `/api/auth/employer-request` | Login (students) | Turns the account into an unverified employer. Body: `{ "company_name": "..." }` |
| GET | `/api/account/export` | Login | Download my data |
| DELETE | `/api/account` | Login | Deletes the login, along with its profile, tracker, and resumes |

### Jobs

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/jobs` | Public | Open jobs, newest first, 50 per page. Query: `type`, `level`, `setting`, `paid`, `q`, `page` |
| GET | `/api/jobs/:id` | Public | One job |
| GET | `/api/jobs/for-me` | Login | Opportunities: every filter and sort, with Best fit scores and reasons |
| GET | `/api/jobs/picked` | Login | Picked for you: the 3 best-fitting jobs. Query: `round`, `hide` |
| GET | `/api/jobs/refresh` | Login | When the job sites were last checked |
| POST | `/api/jobs/refresh` | Login | Checks the job sites for new listings, at most once every 30 minutes site-wide |
| POST | `/api/web-search` | Login | Search the web (see [below](#search-the-web)) |

### Student data

| Method | Path | Access | Description |
|---|---|---|---|
| GET, POST | `/api/applications` | Login | List or add Application tracker entries |
| PATCH, DELETE | `/api/applications/:id` | Login | Update or remove an entry |
| GET, PUT | `/api/resumes/me` | Login | Read or save your resumes. PUT returns `409` if another device saved first. |
| GET, PUT | `/api/student-profile/me` | Login | Read or save your profile |

These routes only ever read or change the logged-in student's own data.

### Employer and admin

| Method | Path | Access | Description |
|---|---|---|---|
| GET | `/api/jobs/mine` | Employer | Your posts, in every status |
| POST | `/api/jobs` | Employer | Posts a job. It stays `pending` until the employer is verified. |
| PATCH | `/api/jobs/:id` | Employer, Admin | Edits a job |
| POST | `/api/jobs/:id/close` | Employer, Admin | Closes an open job. Its link keeps working. |
| DELETE | `/api/jobs/:id` | Employer, Admin | Employers can withdraw a pending post. Admins can remove any job. |

Employers can only change their own jobs, and each can have at most 100 open or pending jobs. To verify an employer, an admin runs this in the Supabase SQL Editor, which also opens all of that employer's pending jobs:

```sql
select public.verify_employer('<employer-user-id>');
```

## Job importer

The importer (`backend/src/import-jobs.ts`) pulls listings from these sources, listed in `backend/src/import-runner.ts` with one file each in `backend/src/job-sources/`:

| Source | Key needed | Notes |
|---|---|---|
| Greenhouse, Lever, Ashby, SmartRecruiters, Workable | None | Company job boards, including about 690 boards in `found-boards.json` |
| SimplifyJobs, vanshb03, CO0Oper, SpeedyApply | None | Community-maintained internship lists on GitHub |
| NSF ETAP | None | Research programs |
| precollege-finder | None | Programs for high school students |
| USAJOBS | `USAJOBS_API_KEY`, `USAJOBS_EMAIL` | Federal jobs |
| Adzuna | `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | 76 requests per import (every major nationwide, plus near Boston and Worcester), so about one full import a day fits the free plan |
| JSearch | `JSEARCH_API_KEY` or `OPENWEBNINJA_API_KEY` | About 200 requests a month on the free plan |
| Web | `AI_API_KEY` | Postings found by Search the web, confirmed on the hiring site |

How it behaves:

- New and changed listings are saved to the `jobs` table, and listings a company has taken down are closed. If one company's board can't be reached, only that company's existing jobs are left as they are.
- Only jobs in the US, or that might be, are kept.
- Adzuna and JSearch jobs stay listed for 14 days after they last appear in a search, because each search only returns the newest results.
- After each import, `ai-tags.ts` has the AI model tag new jobs with the majors and skills they fit, the years of experience they ask for, and their must-have skills. Best fit uses these tags. Only public job posts are sent to the AI, never anything about a student.
- `--quick` runs only the sources with no daily limit (the same ones the Refresh button uses). Without `--skip-unset`, a source with no key is skipped and the run exits with an error code, so the gap gets noticed.
- The live site shows whatever is in the `jobs` table, so run an import before a demo.

To add a company, add it to the list at the top of its source's file in `backend/src/job-sources/`. To find many at once, run `npm run find-boards`. It looks through the GitHub lists for links to company job boards, checks that each board still exists, and saves them to `found-boards.json`. It needs no keys and doesn't touch the database. Run it every few weeks and commit the file.

### Scheduled imports

`.github/workflows/update-jobs.yml` runs the importer on GitHub's servers:

- **Every 6 hours:** a quick run (sources with no daily limit).
- **Daily at 10:43 UTC** (about 6 AM in Boston): a full run, including Adzuna.

Every run reads the committed `found-boards.json`. To turn the workflow on in this repo or a fork:

1. **Actions** tab: if GitHub asks, turn workflows on.
2. **Settings → Secrets and variables → Actions → Secrets:** add `SUPABASE_URL` and `SUPABASE_SECRET_KEY`, plus any of `ADZUNA_APP_ID`, `ADZUNA_APP_KEY`, `USAJOBS_API_KEY`, `USAJOBS_EMAIL`, `JSEARCH_API_KEY` (or `OPENWEBNINJA_API_KEY`), and `AI_API_KEY`. Sources without a key are left out.
3. **Same page → Variables:** add `RUN_JOB_IMPORTS` with the value `true`. Copies of the repo without it skip the workflow. For Groq instead of Gemini, also add `AI_BASE_URL` and `AI_MODEL` (and optionally `AI_JOBS_PER_RUN`).
4. **Test it:** Actions → **Update job listings** → **Run workflow**. Tick the box to run every source. The log shows what each source saved.

GitHub pauses scheduled workflows in a repository with no activity for 60 days.

### Search the web

Once a student has typed a search on Opportunities, they can ask Gemini, with Google Search, for more postings (`backend/src/web-search.ts`).

- Only the typed words are sent, never the student's profile, as the Privacy Policy states.
- Every link is checked against the hiring site's own job feed (Greenhouse, Lever, Ashby, SmartRecruiters, or Workable; `job-sources/web.ts`). Made-up and closed postings are dropped. Confirmed postings are saved for everyone as source `web` and checked again on every import.
- The company name shown comes from the hiring site or `found-boards.json`, never from the AI.
- Limits: 10 searches per student per day and 200 site-wide (set with `WEB_SEARCHES_PER_STUDENT` and `WEB_SEARCHES_PER_DAY`), with at most 3 running at once.
- It needs `AI_API_KEY` on the host. If the key can't use Google Search, the page says web search isn't available, the search isn't counted, and web search pauses for 10 minutes.

## How student data is stored

- **Saved to the account.** The profile, resumes, and Application tracker live in the `student_profiles`, `resumes`, and `applications` tables, so they're the same on every device.
- **Cached in the browser.** Each browser keeps a copy in `localStorage`, keyed by account ID. Pages open instantly, and changes made while the server can't be reached are sent as soon as it's back. The tracker and Resume builder each show whether the latest changes are saved.
- **Shared computers.** Each person only sees their own copy. Logging out doesn't delete the local copy, and a pending change is only ever sent to the account that made it.
- **Conflicts.** If another device saved a resume more recently, the Resume builder asks which version to keep instead of overwriting it.
- **Shared fields.** The profile and resume share a name, city, first school, and skills, kept in sync by `frontend/src/data/profile-resume-sync.js`.
- **Older data.** A resume or tracker saved in the browser before accounts stored them moves to the account the first time the page opens.

## Privacy and legal pages

`/privacy-policy`, `/cookie-policy`, and `/terms-of-service` are public and linked from every page's footer. They describe only what the site actually does (checked 2026-11-16): no cookies, no analytics, no ads, no trackers, and self-hosted fonts, so visitors' browsers only ever contact the site itself and Supabase. That's why there's no cookie banner: there's nothing optional to agree to.

The facts behind these pages are in `frontend/src/data/legal.js`: who runs the site, the contact email, the services used, and everything saved in the browser. Any value still set to `null` appears on the pages as a highlighted **[To fill in: ...]** under a "Draft" notice, which disappears once everything is filled in. Paragraphs marked "Needs legal review" need review by someone qualified.

> [!IMPORTANT]
> Before the site stores anything new in the browser or adds a third-party service (especially analytics or ads), update `legal.js` and the policy pages. Anything optional needs a real consent choice before it loads.

## Deployment

| Part | Host |
|---|---|
| Frontend | Vercel |
| API | Render (Railway also works) |
| Database and auth | Supabase |
| Scheduled imports | GitHub Actions |

### 1. Backend (Render)

Create a web service from the GitHub repo:

| Setting | Value |
|---|---|
| Root directory | `backend` |
| Build command | `npm install` |
| Start command | `npm run start:host` |
| Node version | 22 or newer |

Set these environment variables on the host:

- `SUPABASE_URL` and `SUPABASE_SECRET_KEY`: the same values as `secrets.env`. They stay on the host and never go on Vercel.
- `AI_API_KEY` (optional): turns on Search the web. `WEB_SEARCHES_PER_STUDENT` and `WEB_SEARCHES_PER_DAY` can override its limits.
- `JWT_KEY` is no longer used and can be deleted.

The host sets `PORT` itself. To check the deploy, open the backend's address: `/` shows `ABOUT`, `/api/health` returns `{"ok":true}`, and `/api/jobs` returns jobs as JSON.

Render's free plan stops the server after a period with no traffic, and the next request can take up to a minute. To hide most of that wait, every page calls `/api/health` as soon as it opens (`frontend/src/wake-server.js`), which wakes the server and starts loading the job list while the student is still reading.

### 2. Connect the frontend to the backend

The first rule in `rewrites` in `frontend/vercel.json` passes `/api/*` to the Render service:

```json
{ "source": "/api/(.*)", "destination": "https://scoutsearch-4grg.onrender.com/api/$1" }
```

If the backend moves, update that address (keep `https://` and `/api/$1`), then commit and push; Vercel redeploys automatically.

> [!CAUTION]
> Only ever point this rule at an address the team controls. Vercel forwards every user's login token to it.

### 3. Frontend (Vercel)

Import the repo into Vercel:

- **Root directory:** `frontend`. This is required, since the root `package.json` is a leftover.
- **Framework preset:** Vite. This fills in the build command `npm run build` and the output directory `dist`.
- **Environment variables:** `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`, for both Production and Preview. Set them **before** the first build: Vite copies them into the site at build time, so changing one requires a redeploy.

Vercel deploys `main` to production. Every other pushed branch gets its own preview address.

### 4. Supabase (production)

Under **Authentication → URL Configuration**:

- **Site URL:** the live Vercel address.
- **Redirect URLs:** keep `http://localhost:5173/**` and add `https://YOUR-PROJECT.vercel.app/**`.
- **Preview deployments:** don't add a wildcard such as `https://*-YOUR-VERCEL-ACCOUNT.vercel.app/**`. Supabase sends password-reset and Google login codes to any address on this list, so a wildcard trusts every address that matches it. To test login on a preview, add that one preview's exact address temporarily, or use a separate Supabase project for previews.

Login, sign-up, and password reset send people back to the address they started on, so it has to be on this list.

### 5. Security checklist

These settings live in the dashboards, not the code, so someone with access needs to check them (from the 2026-11-17 security audit):

- [ ] **Supabase → Authentication → Attack Protection:** turn on CAPTCHA (Cloudflare Turnstile is free). Without it, fake sign-ups or reset requests can use up the project's hourly email allowance, and real students get no emails.
  > Turn CAPTCHA on **only after** the frontend sends a `captchaToken` in `signUp`, `signInWithPassword`, and `resetPasswordForEmail`, and the Turnstile address is added to the CSP in `frontend/vercel.json`. With CAPTCHA on and no token, Supabase rejects every sign-up and login.
- [ ] **Supabase → Authentication → Sign In / Providers → Email:** keep **Confirm email** on, so nobody can sign up with someone else's address.
- [ ] **Supabase → Authentication → URL Configuration:** no wildcard redirect URLs.
- [ ] **Supabase → Project Settings → Data API:** note the **Max Rows** value (1000 by default).
- [ ] **Old password login:** `/auth/signup` and `/auth/login` were removed (`backend/plans.md`, Task S5). Redeploy Render so they're gone from the live API too, then run `backend/sql/drop-old-users.sql` to drop the table they used.

### 6. Check the live site

- Open a deep link such as `/discovery` directly, then refresh it.
- Sign up, log in (email and Google), and log out.
- Request a password reset: the email's link must open the Vercel site, not localhost.
- Opportunities loads real jobs. Save one: it appears on the Application tracker with "Saved to your account." under the title. Log in on a second device or a private window, and it's there too. Do the same check for the Resume builder.
- The browser console (F12) shows no errors. On preview deployments, an error about `vercel.live` is expected: the CSP blocks Vercel's comment toolbar. It's harmless, and the toolbar can be turned off in the project's settings.

### Security headers

`frontend/vercel.json` sends security headers with every page: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, and a strict Content-Security-Policy. The CSP allows the two inline blocks in `frontend/index.html` (the theme `<script>` and the `<style>` after it) by their SHA-256 hash.

**If you change either block,** even by one space, rebuild and print the new hashes:

```bash
cd frontend && npm run build
node -e "const h=require('fs').readFileSync('dist/index.html','utf8').replace(/\r\n?/g,'\n');const f=(t)=>'sha256-'+require('crypto').createHash('sha256').update(t).digest('base64');console.log('script-src', f(h.match(/<script>([\s\S]*?)<\/script>/)[1]));console.log('style-src ', f(h.match(/<style>([\s\S]*?)<\/style>/)[1]))"
```

Replace the old hashes in `vercel.json`. Otherwise the browser blocks the theme script and pages briefly show the wrong colors. Read the hashes from `dist/`, not the source, because the build compacts the `<style>` block.

Two other CSP rules to keep in mind:

- `font-src 'self'`: fonts can only come from the site itself, so a font from Google Fonts or another site would be blocked. Put font files in `frontend/public/fonts/`.
- `connect-src`: if the Supabase project moves to a custom domain, add that domain here.

## Project documentation

| File | Contents |
|---|---|
| [`backend/plans.md`](backend/plans.md) | Backend task list, owners, and the API contract |
| [`frontend/plans.md`](frontend/plans.md) | Frontend task list |
| [`DESIGN.md`](DESIGN.md) | Design system: colors, typography, and components |
| [`PRODUCT.md`](PRODUCT.md) | Product brief: users, positioning, and principles |
| [`CLAUDE.md`](CLAUDE.md), [`AGENTS.md`](AGENTS.md) | Instructions for AI coding assistants |

## Contributing

- **Branches.** Work on your own branch (for example, `Anthony-work`), merge `main` into it often, and open a pull request into `main`. Vercel builds a preview of every pushed branch.
- **Scope.** Work is split by feature, and owners are listed in `backend/plans.md`. Stay inside your own area.
- **Checks.** Run the commands in [Testing](#testing) before opening a pull request.
- **Code style.** Comment in plain language, explaining *why* the code does what it does. Backend relative imports use the `.js` extension (`import { supabase } from './db.js'`). Supabase calls destructure `{ data, error }`, check `error` first, and send the client a generic error message.
- **Secrets.** Never commit `secrets.env`, `.env.local`, or any real key.

## Credits and license

- Fonts: [Atkinson Hyperlegible Next](https://github.com/googlefonts/atkinson-hyperlegible-next), [Inter](https://github.com/rsms/inter), and [Overpass](https://github.com/RedHatOfficial/Overpass), self-hosted under the SIL Open Font License (see `frontend/public/fonts/`).
- The Resume builder's layout is based on Jake's Resume; see `frontend/public/resume-template-license.txt`.
- Location search uses US Census Bureau place lists (public domain).
- Licenses for the npm packages bundled into the site are written to `third-party-licenses.txt` on every build and served at `/third-party-licenses.txt`.

This repository doesn't have a license yet. Until a `LICENSE` file is added, the code isn't licensed for reuse outside the team.

Updated
Anthony: Sign Up, Sign in, database
Sign Up steps:
    check if user exists
    hash the password using brcypt
    save the user to a mock data base

Log in steps:
    find the username in database
    make sure the password matches
    generate the jwt token (Jayden will create jwt)
    send token back to client

Create actual database

Code review fixes (from code-reviewer on Anthony-work, 2026-10-18)
    Each task below only touches the files listed in it, so different
    people/agents can work on different tasks at the same time without
    editing the same file. Don't edit files outside your task.

    Shared contract: REPLACED by the SSO contract below. /auth/signup and /auth/login were
    deleted in Task S5 (2026-11-30), so this whole section is history.
        (was) POST /auth/signup   body: { username, password }
        (was) POST /auth/login    body: { username, password }   -> { token }

    [x] Task 1 - JWT payload name mismatch            files: backend/src/auth.ts
        login now signs { username: user.username } to match TokenPayload. Done.

    [x] Task A - auth input checks + generic errors   files: backend/src/auth.ts  (Anthony)
        A1. signup and login: return 400 unless username and password are non-empty strings
            (login currently has no missing-field check at all)
        A2. optional: reject passwords longer than 72 bytes (bcrypt ignores the rest)
        A3. line ~77: change "Key does not exist" to a generic "Server error",
            console.error the real reason

    [x] Task B - remove dead static line              files: backend/src/app.ts
        B1. line 14: remove express.static('frontend') (points at a folder that doesn't exist). Done.

    [x] Task C - clean up root package.json           files: package.json, package-lock.json (repo root)
        [x] C1. revert the added bcrypt, bcryptjs, dotenv, express, jsonwebtoken, next-auth
            (the real ones are in backend/package.json)
        [x] C2. reopened by second review: root files still differ from main
            (@types/bcrypt added, next-auth removed, ~20 lines of npm init metadata,
            ~1900-line lockfile diff). From the repo root run:
                git checkout main -- package.json package-lock.json
            then `git diff main -- package.json package-lock.json` should print nothing.
            Removing express.js / next-auth for real is a separate team decision, not this task.
        [x] C3. third review: local main was 34 commits behind GitHub, so C2 "reverted" to an
            old version. Fixed by restoring the root files to this branch's version
            (= origin/main) and moving local main to origin/main. The PR now doesn't touch them.
            Always compare against origin/main: `git diff origin/main -- <file>`

    Second review fixes (code-reviewer, 2026-10-18)

    [x] Task D - log errors + login fixes             files: backend/src/auth.ts  (Anthony)
        D1. console.error the Supabase error before each "Database error" 500
            (signup lookup, signup insert, login lookup) so the terminal shows why it failed.
            Client message stays generic.
        D2. only enforce the 72-byte password limit on /signup, not /login,
            so accounts made before the limit can still log in
            (e.g. give checkCredentials a flag, or do the length check in /signup only)
        D3. optional: stop login timing from revealing which usernames exist:
            always run bcrypt.compare, against a dummy hash made once at startup
            when the user isn't found, then `if (!user || !match) return 401`

    [x] Task E - catch-all error handler              files: backend/src/app.ts
        E1. after the routes, add a final error handler that console.errors the error
            and returns 500 { error: 'Server error' } instead of Express's
            default HTML page with a stack trace

    Jayden:
        middleware.ts:27 has the same "Token Key does not exist" message as A3
            -> console.error the real reason, return 500 { error: 'Server error' }
        middleware.ts:32 returns 403 for an invalid/expired token, 401 is the usual code
        middleware.ts:19 comment says the header is "Bearer: token", it's "Bearer token" (no colon)
        (authenticateToken isn't used on any route yet, so none of these break anything today)

    Not ours - pass to the frontend team (Anthony and Jayden are backend only):
        Login.jsx / Signup.jsx don't call the backend yet, they just navigate to /Feed
        The forms send "email" but the backend expects "username"
        Frontend on :5173 needs a Vite proxy (or backend CORS) to reach :3000

SSO login (planned 2026-10-19) - replaces username/password with Supabase Auth
    Full explained plan: https://claude.ai/artifact/GpzZCXLLkqfbSs4iJTWUdh
    $0 budget: free tiers only. Never enter a credit card. Apple is skipped ($99/yr).
    Providers: google, github, linkedin_oidc, azure (skip azure if it asks for a card)
    Start with Google only, end to end, then add the others (dashboard work, no code changes).
    Each task only touches the files listed, so tasks can run in parallel.

    Shared contract (the only one now: SSO shipped, and S5 deleted the old password routes):
        Backend routes are under /api (done in S4), because the frontend's
        /auth/callback page also starts with /auth: a Vite proxy for "/auth" would send the
        login redirect to Express and it would 404. Frontend proxies only "/api".
        authenticateToken sets  req.user = { id: string, email: string | null }   (id = auth.users.id)
        GET /api/auth/me  protected -> { id, email, username, display_name, avatar_url,
                                         role, company_name, employer_verified,
                                         employer_status, employer_note, verified_at },
                          creates profile on first call; errors: { error } with 401/500
                          (the last three were added 2026-12-05 for the employer portal; until then
                          it ended at employer_verified. DEVELOPMENT.md explains each one)
        Frontend sends  Authorization: Bearer <supabase access_token>

    ORDER MATTERS: run S2 (RLS on) BEFORE S1c (handing out the publishable key).
        public.users has password hashes and RLS off. Anyone with the publishable key
        could read them at <SUPABASE_URL>/rest/v1/users until RLS is on.

    [x] Task S1 - Supabase dashboard setup             files: none (dashboard only)  (Anthony)
        [x] S1a. Authentication -> URL Configuration: Site URL http://localhost:5173,
             add redirect URL http://localhost:5173/**
        [x] S1b. Google Cloud Console: make a free OAuth "Web application" client
             (redirect URI = the callback shown in Supabase's Google provider page).
             Don't turn on billing. Paste client ID + secret into Supabase, enable Google.
        [x] S1c. ONLY AFTER S2c: copy the PUBLISHABLE key for the frontend team.
             never share the secret key.
             (done: the frontend logs in with it, frontend/src/supabase.js)

    [x] Task S2 - profiles table                       files: backend/sql/profiles.sql (new)  (Anthony)
        [x] S2a. SQL written in backend/sql/profiles.sql (profiles keyed to auth.users.id,
             RLS on, read-own-row policy only, no insert/update policies: all writes go
             through our backend, which uses the secret key)
        [x] S2b. the same file also turns on RLS for public.users
        [x] S2c. read it through, then run it in the Supabase SQL Editor

    [x] Task S3 - server-side client options           files: backend/src/db.ts  (Anthony)
        S3a. createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } })

    [x] Task S4 - GET /api/auth/me                     files: backend/src/auth.ts, backend/src/app.ts  (Anthony)
        Done 2026-11-30. Also sends role, company_name, employer_verified (roles.sql), which the
        frontend needs for F8. An account deleted while its token still works gets 401, not 500.
        Tested in backend/src/routes.test.ts against a fake Supabase (fake-supabase.ts), so the
        tests never touch the real database. Still to try once: the site's own login -> /api/auth/me.
        needs: S2 run, and Jayden's J1a merged FIRST (S4 uses req.user.id, which doesn't
        exist on TokenPayload until J1a; tsx runs anyway but tsc fails). J1b for real tokens.
        S4a. app.ts: app.use('/api/auth', authRouter)  (see shared contract)
        S4b. add GET /me behind authenticateToken
        S4c. look up profiles by req.user.id with .maybeSingle(); if none,
             .insert({ id, email }).select().single() and return it
        S4d. if the insert fails with 23505 (two first visits at once), select the row again
             and return it instead of an error
        S4e. usual style: { data, error }, console.error the real error, generic message

    [ ] Task J1 - middleware uses Supabase tokens      files: backend/src/middleware.ts  (Jayden)
        J1a. TokenPayload -> { id: string; email: string | null }   (merge this before S4)
        J1b. authenticateToken becomes async: Bearer header -> 401 if missing ->
             const { data, error } = await supabase.auth.getClaims(token) ->
             401 if (error || !data)   <- getClaims can return no data AND no error ->
             req.user = { id: data.claims.sub, email: data.claims.email ?? null } -> next()
        J1c. drop the jsonwebtoken import and the JWT_KEY check
             (this also fixes the 3 items in the "Jayden:" list above)
        Progress (2026-11-15): J1a-c written. Tested: no header, empty, garbage and forged tokens
             all get 401 (getClaims THROWS on garbage, so it's wrapped in try/catch).
             Also rejects tokens that aren't role 'authenticated' (the old anon key is a signed token too).
             [ ] still to test with a real login token

    [~] Task S5 - remove old password login            files: backend/src/auth.ts, backend/package.json  (Anthony)
        needs: Google working end to end AND J1 merged
        [x] S5a. delete /signup, /login, checkCredentials, dummyHash (and the legacyAuthGuard in app.ts)
        [x] S5b. npm uninstall bcrypt @types/bcrypt jsonwebtoken @types/jsonwebtoken
        [~] S5c. remove JWT_KEY from secrets.env, update the shared contract above
             contract, secrets.env.example, README, CLAUDE.md done. By hand: delete the JWT_KEY line
             from your own secrets.env, and the JWT_KEY setting on Render (both unused now)
        [ ] S5d. once nothing uses it: drop table public.users
             after this deploys, run backend/sql/drop-old-users.sql in the SQL Editor

    [ ] Task S6 - more providers                       files: none (dashboard only)  (Anthony)
        S6a. GitHub -> S6b. LinkedIn (linkedin_oidc) -> S6c. Microsoft (azure, stop if it asks for a card)

    Not ours - pass to the frontend team:
        [x] install @supabase/supabase-js, shared client with the publishable key (flowType 'pkce')
            (Kevin, frontend/src/supabase.js; exports null if .env.local is missing)
        [x] Google buttons on Login.jsx and Signup.jsx call signInWithOAuth (done 2026-10-24)
        [x] /auth/callback page: not needed. Google redirects back to /login, which finishes
            the login (useEffect + getSession) and goes to /feed
        [x] Vite proxy for /api (NOT /auth), Bearer header on backend calls (after S4)
            (frontend/vite.config.js proxy, frontend/src/api.js adds the header)
        [x] put Supabase values in frontend/.env.local (after S1c)

Jobs: outside sources + employer postings (planned 2026-11-13) - frontend/plans.md B3 + B6
    Real jobs come from two places and land in one jobs table:
        1. official public job APIs (no scraping: LinkedIn, Indeed, Handshake, Glassdoor are out)
        2. employers posting directly. They pick Employer at signup.
           (was, until 2026-12-05: "their jobs stay 'pending' (hidden) until an admin verifies
           them". Now every listing needs an admin's OK on its own, even from a verified employer,
           so fake listings still can't reach students: see "Employer portal" below)
    $0 budget, no new npm packages (Node's built-in fetch). API keys go in secrets.env,
    added by hand: USAJOBS_API_KEY, USAJOBS_EMAIL, ADZUNA_APP_ID, ADZUNA_APP_KEY.

    Sources and their rules (checked 2026-11-13):
        Greenhouse  boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true   no key, one company per call
        Lever       api.lever.co/v0/postings/{site}?mode=json                     no key, one company per call
        USAJOBS     data.usajobs.gov/api/search?HiringPath=student;graduates      free key; headers Host,
                    User-Agent (= the email used to sign up for the key), Authorization-Key
        Adzuna      api.adzuna.com/v1/api/jobs/us/search/{page}?what=intern        free key, free tier is for
                    evaluation/academic use; every Adzuna listing must show an "Adzuna" label linked to adzuna.com
        JSearch     jsearch.p.rapidapi.com/search-v2?query=...&employment_types=INTERN   free RapidAPI key
                    (Basic plan, ~200 requests/month); headers x-rapidapi-key, x-rapidapi-host.
                    /search was removed in fall 2026; v2 puts the list in data.jobs (added 2026-11-15, Jayden)
        Every outside job shows its source and links out to the original posting.

    Shared contract additions (copy into frontend/plans.md once agreed):
        (Updated 2026-12-05 for the employer portal. Lines marked "(was)" are history, kept so the
        old plan can still be read. The current routes are in DEVELOPMENT.md, and the employer
        listing routes still to come are in docs/employer-portal/23-listing-api-spec.md)
        Job also has  source: 'employer' | 'greenhouse' | 'lever' | 'usajobs' | 'adzuna' | 'jsearch'
                      status: 'draft' | 'pending' | 'open' | 'paused' | 'closed' | 'rejected'
                      (was 'pending' | 'open' | 'closed' until 2026-12-05. The three new ones are for
                      employer listings only; imported jobs keep the old three. job-status.ts says
                      who can reach each one)
        Job ids are uuid strings, not numbers
        Job drops is_posted (status already says whether a job is visible)
        GET  /api/jobs                  also takes q= (search) and page=; only returns open jobs
                                        50 per page, newest first; fewer than 50 back = last page
                                        level=college or level=high-school also returns 'both' jobs
                                        empty filters (?type=) count as no filter
        GET  /api/jobs/:id              open, paused and closed jobs (check status); paused and
                                        closed ones come back with apply_url null. draft, pending
                                        and rejected -> 404, like a job that doesn't exist
                                        (was, until 2026-12-05: "open AND closed jobs, never pending")
                                        a past-deadline job still says status 'open' here (the list
                                        hides it): check deadline too before showing Apply
        No public job answer (the lists, a job by link, /for-me, /picked) includes posted_by
                                        (added 2026-12-05: PUBLIC_JOB_COLUMNS in jobs.ts)
        apply_url is always http:// or https:// (jobs.sql step 3), and at most 500 letters for
                                        employer jobs (the tracker's link limit)
        POST /api/auth/employer-request body { company_name, agree: true } -> { profile }
                                        a student (not a high school one), or an employer an admin
                                        rejected; 400 { error, field }, 409, 429 once a day (see JB4)
                                        (was, until 2026-12-05: "(student) body { company_name },
                                        409 if the account isn't a student")
        REMOVED 2026-12-05 (replaced by the employer portal: /api/employer and /api/admin, see
        docs/employer-portal/23-listing-api-spec.md). JB5's routes, kept here as history:
        (was) GET  /api/jobs/mine       (employer)  -> { jobs: [Job] }, every status, newest first
        (was) Built 2026-11-30 (JB5), all need  Authorization: Bearer <token>:
        (was) POST   /api/jobs          (employer)  body { title, type, level, location?, setting?,
                                        paid?, pay_text?, deadline?, description?, requirements?,
                                        apply_url? } -> 201 { job }. Anything else in the body is
                                        ignored. 400 { error } says which field is wrong.
                                        409 at 100 open+pending jobs (closed ones don't count),
                                        or 500 jobs in total, or no company name on the profile
        (was) PATCH  /api/jobs/:id      (owner or admin, employer jobs only) the same fields, only
                                        the ones sent change -> { job }. Can't change status
        (was) POST   /api/jobs/:id/close (owner or admin) -> { job }. 409 if the job is still pending:
                                        closed jobs are readable by link, so closing a pending job
                                        would publish it without a review. Delete it instead
        (was) DELETE /api/jobs/:id      admin: any job -> 204
                                        owner: only their own PENDING job (taking back a post nobody
                                        has seen) -> 204; 409 for a job that's open or closed
        (was) Someone else's job, or a job that doesn't exist: 404 (the same answer for both)
        (Today all five answer 404: "mine" isn't shaped like a job id, and the others no longer exist)

    ORDER: run the files in DEVELOPMENT.md's setup order: jobs.sql before roles.sql, and
    employer-portal.sql last (step 7, after applications.sql).
    (was, until 2026-12-05: "verify_employer in roles.sql updates the jobs table, so that table has
    to exist first". It doesn't anymore: verify_employer only calls set_employer_status in
    employer-portal.sql, and opens nothing)

    [x] Task JB1 - jobs table                          files: backend/sql/jobs.sql (new)  (Anthony)
        JB1a. columns from the contract's Job, plus source, external_id, status, last_seen_at
        JB1b. unique (source, external_id) so re-imports update rows instead of copying them
        JB1c. RLS on, no policies (same as profiles: only the backend reads and writes)

    [x] Task R1 - roles on profiles                    files: backend/sql/roles.sql (new)  (Anthony)
        R1a. profiles: role ('student' | 'employer' | 'admin', default 'student'),
             company_name, employer_verified (default false)
        R1b. verify_employer(user id): sets employer_verified and opens that employer's pending jobs.
             An admin runs it in the SQL Editor for now.
             (the "opens their pending jobs" part was, until 2026-12-05. Now verify_employer only
             verifies: it calls set_employer_status in employer-portal.sql, which also writes the
             admin log, and opens NOTHING. Each listing is approved on its own (review_job, D1).
             set_employer_status can also reject or suspend: see DEVELOPMENT.md, "Admin")
        R1c. revoke execute on verify_employer from public, anon, authenticated
             (otherwise anyone with the publishable key could call it at /rest/v1/rpc)

    [x] Task JB2 - importer                            files: backend/src/job-sources/ (new folder),
                                                              backend/src/import-jobs.ts (new),
                                                              backend/package.json (scripts only)  (Anthony)
        JB2a. one file per source that turns that API's shape into ours; keep only intern/co-op titles
        JB2b. import-jobs.ts, per source: fetch -> drop duplicate ids -> upsert -> close jobs the
              source no longer lists (only if every fetch for that source worked)
        JB2c. "import-jobs" script; run it by hand for now (not on startup: tsx watch restarts
              on every save and would use up Adzuna's daily limit)
        Progress (2026-11-13):
            [x] shared.ts, greenhouse.ts (10 boards), lever.ts (3 sites), import-jobs.ts, the script
            [x] first real run against Supabase: greenhouse 131, lever 67
            [ ] usajobs.ts and adzuna.ts, after their free keys are in secrets.env
            [ ] jsearch.ts written (Jayden, 2026-11-15): run jobs.sql step 4 in Supabase, then a first real run
            [ ] merge similar jobs + only high school / undergrad jobs (Jayden, 2026-11-15): importer steps 1-3,
                jobs.sql step 5 (same title list as NOT_FOR_OUR_STUDENTS in shared.ts)
        Status 2026-11-30: the code for all of these is done. import-runner.ts runs 14 sources
            (USAJOBS, Adzuna and JSearch included, each skipped when its key is missing), with the
            merging and the high school / undergrad rules, and Refresh on Opportunities runs it.
            The open boxes above are only "was it run against Supabase", which the code can't show.

    [x] Task JB3 - read routes                         files: backend/src/jobs.ts (new),
                                                              backend/src/app.ts (one line)  (Anthony)
        JB3a. app.use('/api/jobs', jobsRouter)
        JB3b. GET /: open jobs only, hides past deadlines, 400 on unknown filter values,
              q stripped to letters/digits/spaces/hyphens, 50 per page
        JB3c. GET /:id: check it's a uuid first (404, not a Postgres error turned into a 500)

    [ ] Task J2 - requireRole middleware (= B4)        files: backend/src/middleware.ts  (Jayden)
        needs: J1, R1
        J2a. requireRole(...roles): look up profiles.role by req.user.id, 403 if not allowed,
             set req.role and req.employerVerified. Supabase tokens don't carry our roles,
             so this has to read the table.
        Progress (2026-11-15): J2a written (middleware.ts). Tested: no authenticateToken in front -> 500,
             no profile row -> 403. [ ] still to test with a real profile (profiles is empty until S4)
             (2026-11-30, Anthony: S4 is done, so GET /api/auth/me makes profiles now. The JB5 routes
             use requireRole, and routes.test.ts tests it with real profile rows against the fake Supabase)
             (2026-12-05: the JB5 routes were removed, so that use is history. Now employer.ts uses
             requireRole('employer') for all of /api/employer, and requireRole also sets
             req.employerStatus; tested with real profile rows in employer.test.ts)

    [x] Task JB4 - employer request                    files: backend/src/auth.ts  (Anthony)
        needs: J1, S4, R1
        JB4a. POST /employer-request { company_name }: only while role is 'student' (else 409);
              sets role 'employer', company_name, employer_verified false. Can never set admin.
        Done 2026-11-30. The role check is inside the update, so two requests at once can't slip
        past it. Makes the profile first if /me never ran. Company names: at most 100 letters,
        invisible characters removed. Tested in routes.test.ts.
        Rules changed 2026-12-05 (employer portal, P1; decisions D10 and D11 in
        docs/employer-portal/20-decisions-v2.md): the body is { company_name, agree: true }, and
        agree must be exactly true (the "I'm 18 or older..." checkbox; when it was ticked is kept in
        employer_profiles.attested_at). A student whose profile says high school can't convert (409).
        An employer an admin rejected may ask again (back to 'awaiting'); waiting, verified and
        suspended employers can't. At most once a day (429). The account now goes to
        employer_status 'awaiting' (the database keeps employer_verified in step). Tested in
        routes.test.ts and employer.test.ts. DEVELOPMENT.md has the current contract.

    [x] Task JB5 - employer and admin routes           files: backend/src/jobs.ts  (Anthony)
        needs: JB3, J2, JB4
        JB5a. GET /mine (employer), defined BEFORE /:id so Express doesn't read "mine" as an id
        JB5b. POST / (employer): copy only the allowed fields, never insert req.body directly.
              The server sets source, posted_by, organization (from the profile, never the body)
              and status ('open' if verified, otherwise 'pending')
        JB5c. PATCH /:id and POST /:id/close (owner or admin), employer jobs only
        JB5d. DELETE /:id (admin) -> 204
        Done 2026-11-30, with two changes to the plan from the code review (see the contract above):
            - a pending job can't be closed (that would publish it without a review)
            - so an employer can DELETE their own job while it's still pending
        Also: every field is checked before the database sees it (clear 400s, not 500s), caps
        of 100 open+pending / 500 total jobs per employer, and Opportunities forgets its 5-minute
        copy of the jobs after every change to an open job (never more than one full reload at a
        time, however many changes). Tested in routes.test.ts and job-cache.test.ts (fake Supabase).
        (was) Still to try once on the real site: make yourself an employer, post, verify_employer, close.
              (dropped 2026-12-05: these routes no longer exist, see below)
        REMOVED 2026-12-05 (employer portal, P1; decision D27): the write routes (POST /, PATCH /:id,
        POST /:id/close, DELETE /:id) and GET /mine are gone from jobs.ts, so the contract lines for
        them above are history. Employers will post through /api/employer (employer.ts; the listing
        routes come in P5 and P8) and admins through /api/admin, one route per action, checked in one
        place. No page called the old routes. readJobFields and its tests moved to listing-rules.ts;
        the old routes.test.ts cases were deleted (rewritten in P5/P8). verify_employer no longer
        opens anything (roles.sql): each listing is approved on its own.

    Not ours - pass to the frontend team:
        [ ] F10: ids are uuid strings (Discovery.jsx uses Number(?job=), ApplicationTracker only
            looks jobs up in opportunities.js). Fields follow the contract (location, pay_text).
            Outside jobs have no match/tags and may have null deadline, setting, paid, pay_text.
        [ ] F10: a source label on every outside job; the Adzuna label on Adzuna jobs; Apply opens
            apply_url in a new tab; never render description as HTML
        [~] Signup: Student / Employer choice (save it before the Google redirect); employers then
            enter a company name -> POST /api/auth/employer-request
            (was, until 2026-12-05: "the backend side is ready: JB4 and JB5 are done, contract
            above". Now JB4 has new rules (see JB4) and JB5 was removed)
            Built in the employer portal's P2 (2026-12-05), being tested in the browser: the choice is
            on /signup, carried through the confirm-email link and Google (signup_as, ?next=employer),
            and employers finish at /employer/setup (body { company_name, agree: true }, see JB4)
        [ ] PRODUCT.md: the "every job is made up and labeled an example" rule changes

Employer portal (started 2026-12-05) - employers post their own listings, an admin checks each one
    Started by Kevin (2026-12-05). Anthony has it now (sign up, log in, database: his area).
    The decisions are binding: docs/employer-portal/20-decisions-v2.md (D1-D27, and K1-K3 for Kevin)
    Build plan, with who builds what and the checks each package has to pass:
        docs/employer-portal/22-tpm-build-plan.md
    The routes that exist so far are documented in DEVELOPMENT.md (API reference).
    The short version:
        - every employer listing needs an admin's OK: the company verified AND that listing approved.
          Verifying a company opens nothing (set_employer_status in employer-portal.sql)
        - students only ever see open jobs in the lists; paused and closed ones still answer by link,
          without an apply link; draft, pending and rejected are "not found" (job-status.ts)
        - public job answers never include posted_by (PUBLIC_JOB_COLUMNS in jobs.ts)
        - every release: SQL first (employer-portal.sql in the SQL Editor), then Render, then Vercel

    Packages (M3-M7 are milestones; A = backend, B = frontend, C = admin page + Discovery):
        [x] P0  M3  Safety allowlists: only open/paused/closed reachable by link, no apply link
                    unless open, no posted_by in public answers, tracker keeps the link only for
                    open jobs (A). Its last tests were added 2026-12-05 in routes.test.ts
        [x] P1  M3  Migration + onboarding API: employer-portal.sql, roles.sql, /me's new fields,
                    employer-request rules, GET/PUT /api/employer/company, JB5 routes removed,
                    listing-rules.ts (A)
                    Checked on local Postgres. Hosted migration is still K3.
        [x] P2  M3  Onboarding UI + role shell: the Signup role choice, /employer/setup, /employer,
                    the Company profile, the status banner (B).
        [x] P3  M3  Legal pages, About, guest browsing for employers and admins (C)
        [x] P4  M3  Admin companies: /api/admin (verify, reject, suspend), the admin page's
                    Companies tab (C).
        [x] P5  M4  Listing actions API (pause, resume, close, reopen, delete) + text rules (A)
        [x] P6  M4  Employer dashboard pages (B)
        [x] P7  M4  Admin listings (approve the version read, reject, edit, delete) (C)
        [x] P8  M5  Create, edit, submit listings, caps; the importer ignores employer jobs (A)
        [x] P9  M5  Post form + preview (B)
        [x] P10 M5  Employer listings on Opportunities (C)
        [x] P11 M6  Reports API (A)
        [x] P12 M6  Admin Reports tab, with the Report button (B)
        [x] P13 M7  Apply-press counter API ("fewer than 5" under 5) (A)
        [x] P14 M7  Apply-press counts on the employer pages (B)
        [x] P15 M7  Legal text + the Apply hook, in the same deploy as the counter (C)
        M8 release checks include the local regression, accessibility, and the hosted setup below.

    Kevin only (DEVELOPMENT.md, "Security checklist", has the steps):
        [ ] K3: run backend/sql/employer-portal.sql in the Supabase SQL Editor BEFORE P1's server
            code is deployed (and again whenever it changes). Then check that calling an rpc
            (set_employer_status) with the PUBLISHABLE key answers "permission denied"
        [ ] K2: a separate admin account (not his student/testing account), with Google 2-step
            verification or a long unique password. Set role = 'admin' on it by hand in the SQL
            Editor, on that account only
        [ ] 2FA on the Supabase dashboard
        [x] Email login turned off in Supabase (logging in is Google only, 2026-12-06), and
            /login?next=employer allowed in Supabase's Redirect URLs (Kevin, 2026-12-06)
        [ ] K1: pick a team contact email (teamEmail in frontend/src/data/legal.js, empty until then)
            before employers are invited (end of M5)
        [ ] from the build plan: commit the About.jsx change; Roemer's OK for the Discovery changes
            (a named export from Discovery.jsx, not a move)

Outside listings - PROPOSED (Kevin, 2026-11-14). Not agreed yet: Anthony and Jayden, keep,
change, or drop any of this. Nothing above this line was changed.
    Goal: real listings from outside ScoutSearch, pulled from sources that publish jobs on
    purpose (company job-board APIs, USAJOBS), on a schedule. NOT scraping: LinkedIn, Indeed,
    and Handshake forbid it, and it breaks whenever a site changes. AI only cleans listings
    up, later, and only if the team agrees to the cost (frontend/plans.md D3).
    Full context, and the frontend tasks that wait on these (F17-F19): frontend/plans.md,
    "Outside listings" and D9. These are the same tasks as B14-B18 there.
    $0 budget: phases 1 and 2 use only free sources and free scheduling.

    Shared contract additions (also in frontend/plans.md):
        Job gains: source ('scoutsearch' | 'greenhouse' | 'lever' | 'ashby' | 'usajobs' | ...),
                   source_url, external_id, fetched_at,
                   status: 'pending' | 'published' | 'rejected' | 'expired'
        Students only ever get status 'published'. apply_url = the original posting.
        GET   /api/admin/listings?status=pending   (admin)  -> { jobs: [Job] }
        PATCH /api/admin/listings/:id              (admin)  body { status } -> { job }

    [ ] Task O1 - sources + nightly fetch             files: backend/sql/listings.sql (new),
                                                             backend/src/ingest/ (new)
        needs: the jobs table (frontend/plans.md B6)
        O1a. sources table: id, kind ('greenhouse' | 'lever' | 'ashby' | 'usajobs'), company
             slug or search terms, enabled, last_fetched_at. RLS on, no student access.
        O1b. raw_listings table: source_id, external_id, the JSON exactly as received,
             fetched_at. Keeping the raw copy means a bug in O2 can be fixed and re-run
             without fetching again.
        O1c. one small fetcher per kind. Greenhouse, Lever, and Ashby each have a public,
             read-only list of one company's jobs; USAJOBS needs a free API key (secrets.env).
             Check each one's current terms first.
        O1d. run once a night for free: a Supabase scheduled function (pg_cron + an Edge
             Function) or a GitHub Actions schedule. Log how many listings each source gave.

    [ ] Task O2 - clean up, sort, merge, expire       files: backend/src/ingest/ (new)
        O2a. turn each raw listing into our Job shape, with the source fields above.
        O2b. sort with simple word rules: type (intern / co-op / research), level (high school
             / college), paid, setting (remote / hybrid / on-site). Unsure -> leave it empty.
        O2c. merge duplicates: same organization + title + location = one job.
        O2d. status 'expired' when a listing disappears from its source or its deadline passes.
        O2e. keep our own short summary, not the source's full description (copyright).

    [ ] Task O3 - review queue for admins             files: backend/src/ (a listings router), app.ts
        needs: roles (frontend/plans.md B3, B4)
        O3a. listings from a new source, or marked for high schoolers, start 'pending'.
        O3b. the two /api/admin/listings routes above, behind authenticateToken + requireRole('admin').
        O3c. usual style: { data, error }, console.error the real reason, generic message.

    [ ] Task O4 - more sources (phase 2)              files: backend/src/ingest/
        O4a. Adzuna and The Muse job-search APIs (free plans; credit them the way their terms say).
        O4b. career pages that include the standard schema.org JobPosting data (the format
             Google's job search reads): read that data, not the page's HTML. Respect robots.txt.

    [ ] Task O5 - AI cleanup (phase 3)                files: backend/src/ingest/
        needs: D3 (the team agrees to the cost; it is not free on any AI service)
        O5a. a nightly batch: fill in fields O2's rules missed, write a 2-sentence summary in
             plain language, flag likely scams (asks for money or personal details up front).
        O5b. the answer must come back as JSON in our Job shape; anything that doesn't fit is
             dropped, not guessed.
        O5c. it never publishes: everything still goes through O3's review queue.
        O5d. try it on 20-50 real listings first and compare with what a person would say.
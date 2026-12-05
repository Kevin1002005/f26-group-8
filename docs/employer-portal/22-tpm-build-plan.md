# TPM build plan (2026-12-05)

Prefixes: BS = backend\src\, SQ = backend\sql\, FS = frontend\src\, EP = FS\pages\employer\. Docs: DEVELOPMENT.md, backend\plans.md, frontend\plans.md.

Builders (3 slots):
- A Backend: server, SQL, unit tests; owns DEVELOPMENT.md and backend/plans.md in every phase.
- B Frontend-foundation (M3) then Frontend-employer-pages (M4-M7): owns App.jsx, RequireLogin.jsx, NavBar.jsx, AccountMenu.jsx, api.js, frontend/plans.md in every phase. Others ask B for routes/nav links (added after their page merges).
- C Admin-and-Discovery: admin.ts + admin page, Discovery.jsx, OpportunityDialog, About.jsx, legal pages + legal.js.
- QA owns the scratchpad harness. QA and reviewers are not builders.
LEAD'S RULES FOR ALL BUILDERS: never commit; only the lead or QA runs harness suites (shared ports 3999/5199/9390); builders run `npm test` (backend), `npx tsc --noEmit -p .`, `npm run lint` (frontend); nobody but the lead runs `npm run build` (one frontend/dist). OpportunityDialog: use a NAMED EXPORT from Discovery.jsx (not a new file), so Roemer's original component isn't restructured (Discovery.jsx: Roemer created it 2026-11-05; Kevin has 26 of 30 commits since).

## M3 onboarding
P0 Safety allowlists (A, first): BS job-status.ts, jobs.ts, applications.ts, web-search.ts, routes.test.ts. [DONE by the lead: LINKABLE = open, paused, closed; GET /:id allowlist; apply_url null when not open; PUBLIC_JOB_COLUMNS; 2 tests.] Remaining: tests for draft/paused/rejected by link (rows pushed straight into the fake's table); posted_by missing from /for-me and /picked; tracker add saves link: null unless the job is open (applications.ts:160).
P1 Migration + onboarding API (A, after P0): SQ employer-portal.sql (draft + lead's corrections 1-3), SQ roles.sql; BS fake-supabase.ts, middleware.ts, auth.ts, employer.ts (new; GET/PUT /company only), listing-rules.ts + listing-rules.test.ts (new; readJobFields + Anthony's tests move), employer.test.ts (new), jobs.ts (JB5 write routes + /mine removed), routes.test.ts, job-cache.test.ts, account.ts (export incl. company profile; delete clears the job cache), app.ts; DEVELOPMENT.md (setup row 7, D24 checklist), backend/plans.md. Unit tests: /me returns employer_status, employer_note, verified_at; employer-request: agree required, high-school account refused, re-ask only from student or rejected, once a day, suspended never changes, extra body fields ignored; company profile per state; name/website change after verification 409. Changing on purpose: routes.test.ts JB5 cases (258-662) deleted (rewritten in P5/P8); routes.test.ts:164 new shape; job-cache.test.ts:76-103 replaced. QA: stack.mjs SQL list + guard; sql-check (six statuses, RLS on 4 new tables, functions not security definer + revoked, rpc with publishable key -> permission denied, DB refuses unsafe opens, suspended stays suspended, version increments, lines 171-191 flip); rewrite employer-smoke-check; linkable-check with six statuses.
P2 Onboarding UI + role shell (B; start during P0, merge after P1): FS data/my-account.js, data/employer-company.js (new); components/RequireLogin.jsx, App.jsx (/home, /employer/setup, /employer), NavBar.jsx, AccountMenu.jsx; pages/Signup.jsx, Login.jsx, Welcome.jsx; EP EmployerSetup.jsx, EmployerLayout.jsx (menu lists only working sections; status banner), CompanyProfile.jsx; frontend/plans.md (incl. line 491). QA e2e: role choice survives confirm-email + Google; employers never see /welcome or the school question; checkbox required; HS account can't convert; banner per state; a11y. Changing on purpose: firstrun-e2e, welcome-e2e, sign-up mock (signup_as, next=employer).
P3 Legal, About, guest browsing (C; text during P0/P1): FS TermsOfService.jsx, DataPolicy.jsx, About.jsx (from the lead's uncommitted change), data/legal.js (bump; teamEmail: "" single constant), components/ProfileFields.jsx:349, StoragePolicy.jsx (only if B stores anything in the browser), Discovery.jsx (non-students get the guest view; waits for my-account.js). QA: legal-e2e (version/date change on purpose), about-loggedin, guest, opps, levelfirst, csp.
P4 Admin companies (C, after P1): BS admin.ts + admin.test.ts (new), app.ts (A stays off app.ts until M6); FS data/admin.js, pages/admin/AdminReview.jsx (Companies tab; flags use the CONFIRMED login email; typed business email "not checked"; Verify/Reject/Suspend with note; "Email this employer" mailto). B then adds /admin route + nav. Tests: every /api/admin route 401 guest, 403 student/awaiting/verified employer, 200 admin; verify opens nothing; note required except verify; suspend -> rejected + tracker links cleared by job_id; lifting reopens nothing; admin_actions row + cache clear. QA: admin-api-check + admin e2e.

## M4 dashboard
P5 Listing actions API + rules (A): BS employer.ts (GET /jobs with review_state, changed_fields, submitted_at; GET /jobs/:id; pause, resume, close, reopen, DELETE), listing-rules.ts + test (D14, D15, D17 + admin flags), employer.test.ts, job-cache.test.ts, rate-limit.ts (new). Tests: action x status x employer state; other employer 404; D5 reopen (past deadline 400); D6 delete 204/409; every action clears the cache; text rules must NOT block Node.js, B.S., a.m., 2026-2027, $25/hr, ZIP.
P6 Dashboard UI (B): EP Overview.jsx, MyListings.jsx, Applicants.jsx (explanation only), EmployerLayout.jsx; FS data/employer-jobs.js, pages/Settings.jsx (D23), App.jsx. Only buttons whose routes exist.
P7 Admin listings + shared dialog (C): BS admin.ts (list, approve with version via review_job, reject, PATCH, DELETE) + admin.test.ts; FS AdminReview.jsx (Listings tab), data/admin.js; OpportunityDialog as a named export from Discovery.jsx; Discovery paused wording. Tests: stale 409; own listing 403; first approval sets approved_at + posted_at; cache cleared; unverified employer 409.

## M5 posting
P8 Create/edit/submit (A): BS employer.ts (POST draft, PATCH per D3, submit, copy, caps, awaiting max 3 pending, contract + HS 400), employer.test.ts, listing-rules.ts, import-runner.ts (D19); DEVELOPMENT.md. Tests: full status x action x user table; "every listing starts as a draft; nothing opens without approval"; import-check: employer rows in every status unchanged.
P9 Post form + preview (B): EP PostOpportunity.jsx (new), MyListings.jsx, Overview.jsx; FS data/employer-jobs.js, App.jsx. Preview uses the dialog (changes via C). e2e: a11y, <img onerror> plain text.
P10 Discovery integration (C, M5 into M6): BS jobs.ts (extra public column set with the 42703 fallback), fit.ts, high-school.ts + tests (grades, min age in "Can I apply?", "costs money" pay line); FS Discovery.jsx; data/legal.js + StoragePolicy.jsx (form copy in the browser); in M6 FS data/reports.js + Report button. QA: new code against the old schema -> no 500.

## M6 student integration
P11 Reports API (A): BS reports.ts + reports.test.ts (new), admin.ts + admin.test.ts (A owns them in this phase), app.ts, account.ts (export incl. reports filed), rate-limit.ts.
P12 Admin Reports tab (B): FS AdminReview.jsx, data/admin.js (B owns them in this phase). Report button + Reports tab ship together.

## M7 analytics
P13 Apply counter API (A): BS apply-presses.ts + test (new), employer.ts, app.ts; under 5 -> "fewer than 5" on the server; QA canary.
P14 Applicant counts (B): EP Applicants.jsx, Overview.jsx; FS data/employer-jobs.js.
P15 Legal text + Apply hook (C): FS DataPolicy.jsx, TermsOfService.jsx, About.jsx, data/legal.js, Discovery.jsx (+ dialog). Same Vercel deploy that turns on the counter.

## M8 final review
QA full regression, canary, a11y sweep, security test list; Security whole-branch review; Designer WCAG; FDE walkthroughs (bakery owner with Gmail + Google Form; lab staff converting a Google account); PM final acceptance; builders fix only their own files.

## index.css sections
B: "Sign up page: role choice" at the end of the Sign up section; "Top bar: employer and admin links" just above "Switching between light and dark"; an "Employer pages: ..." block just above "Revamp: shared look" (shell, company, overview + listings, post form, applicants, each after the previous); "Settings page: employers" just above "Discovery page"; in M6 "Admin page: reports" at the end of C's Admin section.
C: "Admin page" just above "Error pages"; "About page: for employers" just above "Top bar (NavBar)"; "Discovery page: employer listings" just above "Application tracker page"; legal styles at the end of "Legal pages".
Nobody edits "Revamp" or "Settings: site-wide choices" (must stay last).

## Reviews and gates
Security: P0, P1, P4, P5, P7, P8, P10 (server), P11, P13. QA: every package. Designer: every UI package (WCAG 2.2 AA). FDE: P2, P3, P6, P9, P14. PM: acceptance at each milestone close.
Gate per package: tsc, lint, build, npm test green; QA checks + run-merge.sh no new failures; blocking review findings fixed and re-checked; then merge. Dependents start after.
Milestone close: PM acceptance, Kevin's report (completed, files changed, reviewers + verdicts, test counts, what remains), deploy.

## Kevin only
Now: commit the About.jsx change; Roemer's OK for Discovery changes (lead: named export instead of a move); tell Anthony JB5 routes are removed in P1.
Before the M3 release: separate admin account (Google 2-step or long unique password); Supabase dashboard 2FA; role = 'admin' on it in the SQL Editor; confirm "Confirm email" is on; allow /login?next=employer in redirect URLs.
Every release: SQL first, then Render, then Vercel. K3: run employer-portal.sql before P1's server code (again if it changes). P0: Render only. After the SQL: rpc with the publishable key -> "permission denied".
K1 team email: teamEmail stays empty (no email shown) until given; needed before employers are invited (end of M5).

## Risks + cuts
Risks: P1 critical path (rehearse SQL on the stack); C carries Discovery.jsx (3,800 lines); fake Supabase drift (harness with real SQL is what counts).
Never cut: P0, per-listing review, text rules, suspension, legal text before counters.
Cuts in order: (1) M7 counter; (2) UI for optional D16 fields (Kevin's OK; grades + min age stay); (3) Copy ("Post again") + Overview extras; (4) instant reopen (always review instead).
Ship together: P7 approval with/before P8 submit; Report button with Reports tab; paused wording before the first approval; legal text with sign-up and again with the counter. M4 can ship before M5 with an honest empty state and no Post button.

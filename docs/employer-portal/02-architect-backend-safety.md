# Architect: server, data and safety plan (Milestone 1 report, 2026-12-05)

Anthony's code keeps pending jobs hidden, but two holes let unreviewed text reach students: a verified employer's listing goes live with no review (jobs.ts:1081), and an approved listing can be rewritten afterwards (even when closed) and stay visible. Fix: every employer listing needs an admin OK; wording/link/level edits send it back to review.

## 1. Gaps
Works: pending jobs never leak (GET /:id jobs.ts:1266, tracker add applications.ts:148, lists, cache). Open employer jobs show on GET /api/jobs, /for-me, /picked (openJobs loads every open job). "Can I apply?" works (reads text, not source). requireRole is solid.
Bugs/holes:
1. jobs.ts:1081 verified employer's job opens with no listing review, incl. high-school jobs picks.ts:62-70 recommends to minors; against plans.md O3a. HS students can see college jobs too (guests, changing "Who it's for"), so reviewing only HS jobs isn't enough.
2. jobs.ts:1113-1130 (PATCH 1151): owner can rewrite an approved job (description, apply link, level) and it stays live ("approve harmless, swap in scam"); also works on closed jobs (readable by link, on trackers).
3. jobs.ts:1167 cache only cleared if job open after the change; once edits can move open->pending, always clear after a successful PATCH.
4. roles.sql:44-48 verify_employer opens every pending job at once (company check != reading each listing); run in SQL Editor so the 5-minute job cache (jobs.ts:199) is never cleared.
5. jobs.ts:34-36 JOB_COLUMNS includes posted_by; every public route (GET /api/jobs, /:id, /for-me, /picked, web-search.ts:271) hands out the employer's account id. Frontend never uses it.
6. jobs.ts:971-997 apply link optional for employer jobs and http:// allowed; Discovery.jsx:1708 shows Apply only with a link, so contact details end up in the description; https://acme.com@evil.example, shorteners, raw IPs pass.
7. jobs.ts:1222 owner can delete any pending job; once approved jobs can return to pending, an employer could erase a listing students saw/reported.
8. auth.ts:171-177 only a student can ask to be an employer (a rejected employer can never retry); no website or request time saved; PROFILE_COLUMNS (auth.ts:25) has no review note.
9. jobs.ts:798 an unverified account can fill the queue with 100 pending jobs.
10. account.ts:23-31 export leaves out an employer's jobs (Privacy Policy promises everything); delete (54-61) removes their jobs (jobs.sql:38) but doesn't clear the cache (deleted listings show up to 5 minutes).
11. applications.ts:157-158 tracker copies apply_url into the card's link: removing a scam listing leaves its link on every student's tracker.
12. ai-tags.ts:173 employer jobs tagged only after an import (<= 6h), fine; employer text goes to Gemini's free tier (Privacy Policy must say so); jobs.sql:184-190 trigger doesn't reset ai_majors/ai_skills on edit (low).
13. high-school.ts:66-71, fit.ts:629-634: a pay line "Costs $300" shows as a normal "Costs $300 to attend" line: pay-to-join red flag for minors.
14. Discovery.jsx:88 employer jobs labelled "ScoutSearch" reads as if we're the employer; suggest "Posted on ScoutSearch · Verified employer".
15. jobs.ts:1207 admin-deleted imported job comes back on next import (out of scope).

Small changes to Anthony's code:
- jobs.ts POST: status 'pending' always; max 5 waiting jobs while unverified; 409 for a rejected employer (profile lookup at 1050).
- readJobFields: apply link required + rules (section 3); paid required on POST.
- PATCH: non-admin change to title/description/requirements/pay_text/location/apply_url/level also sets status 'pending', reviewed_at null; non-admins can't edit closed jobs (409); always set edited_at = now; always clear the cache.
- owner DELETE: add .is('approved_at', null).
- public routes: PUBLIC_JOB_COLUMNS without posted_by.
- /mine: add review_note, reviewed_at, edited_at, computed review_state (waiting | changes-requested | live | closed).
- auth.ts employer-request: { company_name, company_website (https), agree: true } (18+ and allowed to post); allow students AND unverified employers (.in('role',['student','employer']).eq('employer_verified', false)); at most once a day; set employer_requested_at, clear employer_reviewed_at, rename their pending jobs to the new company name.
- /me: add company_website, employer_note, computed employer_status (none | waiting | verified | rejected).
- account.ts: jobs + reports in export, clear cache after delete. app.ts: mount /api/admin, /api/reports.

## 2. Admin routes (new backend/src/admin.ts; router.use(authenticateToken, requireRole('admin')); non-uuid ids -> 404)
- GET /api/admin/employers?status=waiting|verified|rejected -> { employers: [{ id, email, company_name, company_website, employer_requested_at, employer_reviewed_at, employer_note, employer_verified, jobs: {pending,open,closed}, flags }] } oldest first.
- POST /api/admin/employers/:id/verify { note? } -> { employer }; sets verified, reviewed_at, note null. Does NOT open listings.
- POST /api/admin/employers/:id/reject { note } required <=500 -> { employer, hidden_jobs }; verified false, reviewed_at, note; their open+closed jobs -> pending (hidden, with a note); their jobs' links cleared from trackers; cache cleared. Also how you suspend a bad actor.
- GET /api/admin/jobs?status=waiting|changes-requested|reported|live -> { jobs: [job + edited_at, review_note, reviewed_at, approved_at, employer{...}, flags[], open_reports] }; waiting = employer, pending, reviewed_at null, oldest edit first.
- POST /api/admin/jobs/:id/approve { edited_at } -> { job }; 409 if employer unverified, job changed since loaded, or not pending; status open, approved_at=reviewed_at=now, reviewed_by, note null, only where status pending and edited_at matches; open reports resolved no-problem; cache cleared.
- POST /api/admin/jobs/:id/reject { note } required -> { job }; status pending, note, reviewed_at, reviewed_by; works on open/closed (takes them down); cache cleared.
- DELETE /api/jobs/:id (exists): + resolve open reports 'removed'; clear tracker link where = job's apply_url.
- GET /api/admin/reports?status=open; POST /api/admin/reports/:id/resolve { resolution: removed|no-problem }.
Employer learns why in-app only: /me employer_status + employer_note; /mine review_state + review_note; editing after "changes requested" sets reviewed_at null (back in queue).

## 3. Safety rules
- Every employer listing needs an admin OK (verified company AND approved listing). Wording/link/level edits go back to review; deadline/setting/paid/type don't.
- Blocked (400) in title/description/requirements/pay_text/location: email addresses, phone numbers, web links ("Put the link in Apply link").
- Flagged for admin (backend/src/listing-rules.ts, pure functions): money asks (fee, deposit, gift card, Zelle/Venmo/Cash App/PayPal, wire, crypto, starter kit, "$" outside pay line, pay line saying it costs money); personal info (SSN, bank/routing, DOB, passport, driver's license, home address, photo/selfie); off-site contact (WhatsApp, Telegram, Signal, Snapchat, Kik, Discord, Instagram, "text me", "DM"); unpaid/unstated pay for high schoolers; apply link to form sites (Google Forms, Typeform, Jotform); link domain != company website domain, or free email domain on the employer account.
- Apply link: required, https, <=500, no user@, host has a dot and isn't an IP/localhost, no shorteners (bit.ly, tinyurl, t.co, goo.gl, ow.ly, is.gd, cutt.ly, rebrand.ly, rb.gy, shorturl.at, tiny.cc), no downloads (.exe .apk .zip .dmg .msi). Domain-match check only meaningful if Supabase "Confirm email" is on (it is, per Kevin 2026-11-28).
- Limits: 5 waiting while unverified (plus existing 100 open+waiting, 500 total); employer re-request once a day; reports one per listing per account, 10/day per account (DB-counted) -> 429.
- Reporting (new reports.ts): POST /api/reports { job_id, reason, details? } -> 201 (200 if already). Login; job must be visible (else 404). 3 different students' reports hide an EMPLOYER listing automatically (pending, note "Hidden while we check reports", cache cleared); imported jobs never auto-hidden. Employer never sees who reported.
- Public sees: company name, "Posted on ScoutSearch · Verified employer", apply link's site name, a one-line safety tip, Report button. Never employer email or account id. Employers never see anything about students (no applicant lists, view counts, messages); Privacy Policy (DataPolicy.jsx:144) promises it.

## 4. SQL: backend/sql/employer-review.sql (after roles.sql, before the code goes live)
profiles: company_website, employer_requested_at, employer_reviewed_at, employer_note (+ check: website https <=200, note <=500; backfill requested_at = created_at for employers).
jobs: edited_at timestamptz not null default now(), approved_at, reviewed_at, reviewed_by uuid references profiles on delete set null, review_note (<=500); backfill approved_at = created_at for non-pending employer jobs.
job_reports table (id, job_id references jobs on delete set null, job_title, organization, reporter_id references profiles on delete cascade, reason enum check, details <=1000, created_at, resolved_at, resolved_by, resolution check, unique(job_id, reporter_id)); RLS on; partial index on open reports.
verify_employer replaced: only sets verified/reviewed_at/note, doesn't open jobs; revoke from public, anon, authenticated.
No DB check for "https only on employer jobs" (a not-valid check would block updates to old rows); code enforces it.

## 5. Legal
Terms "Job listings" (TermsOfService.jsx:64-75): employer postings reviewed before they appear; warnings (never pay, never SSN/bank, never WhatsApp/Telegram); Report button. New "For employers" section (18+, authorized, real and lawful listings incl. child-labor rules, equal opportunity, no fees/sensitive info/contact details, applicants' info handled lawfully knowing many are minors, we may reject/edit/hide/remove and suspend, license to show publicly and send to AI tagging). "Your content" (80) and "Ending your account" (106): listings are public; employer accounts can be suspended. Privacy Policy: collect company name, website, listings, review notes, reports; admins see employer email/website; AI section (101) covers employer listings; Job listings (139); retention (175); export/delete (233). legal.js policyVersion + effectiveDate bump.

## 6. Tests (fake Supabase only)
Fake: new columns in profileDefaults/jobDefaults; job_reports with 23505 on unique, reason checks; gte-from-1970 trick instead of a not filter.
Update: routes.test.ts:80 (/me shape), :258, :320, :370, :540; job-cache.test.ts:76-103 (verified post is now pending).
New: admin routes 401/403/200; posting (verified -> pending, 6th waiting 409, rejected employer 409 with note, apply-link cases, email/phone/link in text -> 400 without tripping on "2026-2027", "$25/hr", ZIP); approve (shows on /api/jobs and /for-me right away with cache on, 409 unverified, 409 stale edited_at, 404 imported/bad id); reject and re-review (leaves lists, GET /:id 404, note in /mine, owner edit -> waiting, deadline-only edit stays open, admin edit stays open, owner edit of closed 409, owner delete of once-approved 409 vs never-approved 204); employers (verify doesn't open listings, reject hides open+closed and clears tracker links, re-request once a day, never touches admin/verified); reports (login, 404 pending/missing, twice -> 200 one row, 11/day -> 429, 3 students hide employer job, imported never hidden, report survives job deletion); public answers lack posted_by, /mine has it; export includes jobs + reports; deleting employer account removes their jobs from Opportunities right away; listing-rules.test.ts pure functions.

## 7. Questions for Kevin (architect's defaults)
1. Every employer listing needs approval, even verified/college-only: yes.
2. Wording/link edits hide until re-approved: yes (deadline/setting/paid/type go live).
3. Block emails/phones/links in listing text: yes.
4. Employers 18+ and company website required: yes.
5. Auto-hide employer listing after 3 reports: yes.
6. Email employers about decisions: no (in-app notes only, $0, no email service).

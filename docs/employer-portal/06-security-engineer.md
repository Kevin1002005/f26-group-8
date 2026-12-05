# Security Engineer (Milestone 1 report, 2026-12-05)

## 1. Existing code
Safe: no request makes anyone admin (auth.ts:171-175 only writes 'employer' on a 'student' row, so no rename after verification); PATCH can't change status/organization/posted_by (jobs.ts:847); every write checks the owner (jobs.ts:1121, 1137, 1222), no IDOR; pending hidden on /:id (1266) and tracker save (applications.ts:148); publishable key can't read jobs/applications (RLS on, no policies); verify_employer revoked (roles.sql:62); XSS/javascript: blocked today (React plain text; apply link http(s) checked jobs.ts:986, jobs.sql:80).
Problems:
- H1 jobs.ts:1151-1169, 1113-1122: verified employer gets a harmless job open, then PATCHes apply_url to phishing / level to high-school / description to "text me on WhatsApp": live at once. Fix: non-admin PATCH on an open job sets it back to 'pending' in the same update.
- H2 same + jobs.ts:1266: employers can PATCH closed jobs; GET /:id serves closed jobs; an admin-"closed" scam can be rewritten and still shown. Fix: employers can't edit closed jobs; admin-only 'removed' status that /:id 404s.
- H3 middleware.ts:141-148, roles.sql:25-50: no rejected/suspended state; employer_verified=false leaves open jobs open and the employer can still post/edit/close; role back to student lets them re-request with a new name. Fix: employer_status column, a suspend that hides all listings, status checks on routes.
- H4 roles.sql:44-48: verify_employer opens every pending job unseen; no who/when record. Fix: no auto-open, per-listing approval, admin action log.
- M1 applications.ts:146,158, applications.sql:17, ApplicationTracker.jsx:470: deleting a scam job leaves its apply link clickable in trackers. Fix: takedown clears applications.link for that job_id.
- M2 jobs.ts:973-996: apply_url accepts http:, user@host, shorteners, IPs, any domain. Fix: https only, no userinfo, host = verified company domain or known ATS allowlist.
- M3 jobs.ts:800, 1215-1245, app.ts: deleted pending jobs don't count toward 500 (post/delete forever); no route rate limit. Fix: unverified max 3 pending; express-rate-limit keyed by user id.
- M4 auth.ts:127-189: any account (a 13-year-old's with a resume) becomes an employer instantly; no 18+/authorized check. Fix: separate employer sign-up with both checkboxes; refuse to convert accounts holding student data.
- M5 middleware.ts:88-97: admin logs in with just password/Google, no MFA. Fix: keep claims.aal, require aal2 on admin routes (Supabase TOTP is free).
- L1 Discovery.jsx:88 "via ScoutSearch" suggests we vouch: "Posted by {company}, verified employer" + safety note.
- L2 jobs.ts:34-36 posted_by in every public response: separate public column list.
- L3 Discovery.jsx:1599 comment says backend removes HTML; it doesn't (jobs.ts:829): fix the comment.

## 2. Threat model
- Impersonation ("Google", Cyrillic lookalikes): verify the person: work email at the company domain (no gmail), domain matches website, name unique among verified employers (NFKC), flag mixed alphabets.
- Scams aimed at minors: keyword flag on every text field sends to review even for verified employers; safety note + Report button; reports to admin queue.
- Malicious links: M2 rules; show destination domain next to Apply; no mailto.
- XSS: plain text everywhere incl. admin page (Supabase tokens in browser storage; an admin's is worst); no dangerouslySetInnerHTML/Markdown/auto-linking for employer text; website/contact links use the apply_url check.
- Logos: none in M1 (initials square exists). Employer-URL logos blocked by CSP img-src and would let employers log viewers' IPs (a tracker). Later: upload via backend only, PNG/JPEG/WebP (never SVG), <=256 KB, re-encoded, bucket browsers can't write, re-reviewed on change.
- Contact info public: only company website + a role address at the verified domain; never phone numbers, personal emails, handles, or the account email.
- Spam: M3 limits + per-listing review.
- Admins: 2-3 named, MFA, admin role granted only in the SQL Editor, dashboard members MFA, every admin action logged, approval applies only to the version seen.

## 3. Applicant/privacy model
External apply links; employers see aggregate counts only (taking applications = holding minors' resumes for third parties: teen-privacy laws, retention, breach duties, employer agreements: not proportionate at $0).
Employer sees: Apply-press count (counter stores only job id + week, no user id/IP); saved count (tracker rows with that job_id); totals only, no breakdown, weekly not daily; below 5 shows "fewer than 5".
Even counts contradict "We don't use analytics tools" and "Nothing you save is shown to other people": Privacy Policy "What's collected automatically" ("When you press Apply on a listing an employer posted here, we add one to its count. We don't record who."), "Who handles your information" (employers post directly; "Employers see only totals for their own listings, once there are at least 5, never names or anything that identifies you."); Terms "Job listings" + an "Employers" section (authorized, no fees, no SSN/bank/ID, no off-platform contact, child-labor rules, we remove/suspend); About FAQ ("Employers can't see profiles, or who saved or applied. They see totals only."); legal.js bump + on-site notice before it takes effect.
If native applications ever: per-application opt-in listing exact fields; withdraw anytime; under-18 guardian acknowledgment (legal review first); Terms limit employer use + deletion deadline; in export/delete.

## 4. Rules for DB engineer + architect
- New tables: RLS on, no policies, same file. Views: security_invoker=true or revoke from anon/authenticated. Functions: revoke execute from public/anon/authenticated; never security definer.
- Routers: employer routes under /api/employer (employer role + per-action status check); admin under /api/admin with router.use(authenticateToken, requireRole('admin'), requireMfa); no "if admin" branches in new employer routes.
- Status permissions: awaiting = drafts only, max 3 submitted; verified = submit/pause/close/reopen own; rejected = read-only; suspended = read-only, all listings hidden, company page 404. Ownership checked inside the query (.eq), never a separate step.
- Public about an employer: name, verified badge + date, website domain, reviewed "about" text, city/state, careers link. Never user id, account email, admin notes, rejection reasons, anything about unverified companies. Public company id must not be the user id.
- Re-review triggers: title, description, requirements, pay_text, paid, apply_url, level, type, location, setting; company name, about, logo, website. Instant: pause, close, deadline. Reopen needs review if edited since approval, closed by an admin, or approved > 90 days ago. The approved version stays live while an edit waits; unreviewed text never in JOB_COLUMNS or the openJobs cache.
- Approving: refuse self-approval; update with .eq('version', reviewedVersion); admin_actions log row (admin, action, target, reason, time).
- Preview: owner-only route, never a public link.

## 5. Security tests
Admin routes 403 for students/employers and for admins without aal2; employer A 404 on B's listings/drafts/previews/stats; editing each reviewed field on an open listing leaves old text on /, /:id, /for-me, /picked; can't edit closed/removed; reopening an admin-closed listing 409; rejected/suspended 403 on post/edit/reopen; suspending hides every listing from public routes + cache; lifting suspension doesn't reopen; self-approval refused; stale version approve 409; status/posted_by/role/employer_status/verified in bodies ignored; apply link javascript:/data:/http:/userinfo/IP/shorteners/other domains 400; scam keywords flag even for verified; takedown clears tracker links; counts under 5 "fewer than 5", no route returns student ids, counter rows hold no user id; public employer endpoint never returns email/user id, unverified 404; repeated requests 429; <img onerror> and javascript: in any employer field render as plain text on Opportunities and admin page.

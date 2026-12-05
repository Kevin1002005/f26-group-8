# Discussion round: Architect, C7 settled + final API contract for plan v1

C7: employer actions move to their own routers; JB5's write routes are removed.
- employer.ts at /api/employer (authenticateToken + requireRole('employer')); admin.ts at /api/admin (authenticateToken + requireRole('admin')); reports.ts at /api/reports (authenticateToken). No req.role branches in new routes.
- Remove from jobs.ts: JB5 POST, PATCH, close, DELETE, /mine (jobs.ts:1014-1245); no page calls them. readJobFields + text cleaners move to listing-rules.ts (Anthony's tests move with them). Removes the "/mine before /:id" trap.

Shared answers: 400 {error, field}; 401 not logged in; 403 wrong role or employer status doesn't allow; 404 not yours/missing/not a uuid (ownership inside the query .eq('posted_by', me)); 409 wrong status/over a cap/stale version; 429 rate limit.

employer.ts (/api/employer):
- GET /company -> {company, employer_status, employer_note}
- PUT /company {company fields} -> {company}; name or website change after verification -> 409
- GET /jobs -> {jobs} (EMPLOYER_JOB_COLUMNS + review_state); GET /jobs/:id -> {job}
- POST /jobs {fields} -> 201 {job} as draft (only title required)
- PATCH /jobs/:id {fields} -> {job, sent_for_review}
- POST /jobs/:id/submit, /close, /reopen -> {job}
- POST /jobs/:id/copy -> 201 {job} draft
- DELETE /jobs/:id -> 204

admin.ts (/api/admin):
- GET /employers?status= -> {employers} (email, company, request date, job counts, flags)
- POST /employers/:id/status {status: verified|rejected|suspended, note} -> {employer, hidden}; note required unless verifying; never opens listings; suspending turns every non-draft listing into rejected + clears tracker links; lifting reopens nothing
- GET /jobs?status=pending|open|rejected|reported -> {jobs} with employer, flags, open_reports
- POST /jobs/:id/approve {edited_at} -> {job}; 409 employer unverified or stale edited_at; 403 approving own listing; first open sets posted_at = now
- POST /jobs/:id/reject {note} -> {job}
- PATCH /jobs/:id {fields} -> {job} (status unchanged)
- DELETE /jobs/:id -> 204 (any source; clears tracker links equal to the job's apply_url) [QA: match on job_id only]
- GET /reports?status=open -> {reports}; POST /reports/:id/resolve {resolution} -> {report}

reports.ts (/api/reports): POST / {job_id, reason, details?} -> 201 {report:{id}} or 200 if already reported; 404 unless status in LINKABLE; 429 after 10/day; third report from a different student on an open employer listing -> pending with a note.

Status x action x actor (architect's version; no paused):
| Status | Owner edits | Submit | Close | Reopen | Owner deletes | Admin approves | Admin rejects |
| draft | stays draft | -> pending | 409 | 409 | 204 | 409 | 409 |
| pending | stays, back in queue | 409 | 409 | 409 | 204 if never approved else 409 | -> open | -> rejected |
| open | wording/link/level -> pending; else stays open | 409 | -> closed | 409 | 409 | 409 | -> rejected |
| closed | 409 | 409 | 200 no change | -> open if approved within 90 days + deadline OK, else -> pending | 409 | 409 | -> rejected |
| rejected | stays | -> pending | 409 | 409 | 204 if never approved else 409 | 409 | 409 |
Owner writes need verified; awaiting may make drafts and have at most 3 pending; rejected/suspended 403 on every write. Students: open listed, closed by link only, everything else 404.

Changes to existing files:
- jobs.ts FIRST (before any SQL): export LINKABLE = ['open','closed']; GET /:id uses .in('status', LINKABLE); lists keep .eq('open').
- PUBLIC_JOB_COLUMNS = today's JOB_COLUMNS minus posted_by (GET /, /:id, openJobs, web-search). New public fields via one extra column set using the existing 42703 missing-column fallback in loadOpenJobs (jobs.ts:283), extended to GET / and /:id (no 500 before the SQL runs). EMPLOYER_JOB_COLUMNS (review_note, edited_at, approved_at) only in employer.ts/admin.ts.
- Cache: every successful write in employer.ts, admin.ts, report auto-hide, account deletion calls forgetOpenJobs().
- auth.ts: /me adds employer_status, employer_note; employer-request requires agree: true, sets awaiting + employer_requested_at; 409 if the account already has student data.
- applications.ts:148: .in('status', LINKABLE). account.ts: export adds company, jobs, reports filed; delete calls forgetOpenJobs(). app.ts: mount the three routers.

Disagreements: paused: drop from v1 (close + instant reopen covers it). DB's set_employer_status opens pending on verify; UX's "Verify company opens their waiting listings", "Posted. Students can see it now", "Changes show right away": all break A1/A3. UX "Report later": disagree, minors need it in v1. Generic PATCH /admin/listings {status}: use explicit approve/reject. Security M2 blocking off-domain apply links: flag instead. M5 MFA and C1 shadow copy: later. A10: no counters in v1 (policy text first; not in this contract). C4: link stays required (free Google Form works); apply_instructions optional under the no-contact-info rule.

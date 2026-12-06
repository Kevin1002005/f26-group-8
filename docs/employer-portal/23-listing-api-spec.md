# Listing API spec for M4-M6 (lead, 2026-12-05)

One place that combines the architect's contract (16) with the binding decisions (20: D2-D9, D14-D19, D25, D27) and the SQL in backend/sql/employer-portal.sql. Builders of P5, P7, P8, P11 and their tests work from this table. Where it disagrees with 16, this file follows 20.

## Shared answers
400 { error, field } (field = the form box, so the page can put the message next to it) | 401 not logged in | 403 wrong role, or the employer's state doesn't allow it | 404 not yours / missing / not a uuid (ownership checked inside the query: .eq('posted_by', me)) | 409 wrong status, over a cap, stale version | 429 rate limit (rate-limit.ts, in memory, per user).
Every successful write that can change what students see calls forgetOpenJobs(). Admin writes also log to admin_actions (review_job and set_employer_status log themselves; routes log job-edited, job-closed, job-deleted, report-resolved).

## Columns
- PUBLIC_JOB_COLUMNS (jobs.ts): never posted_by, review_note, version, approved_version, reviewed_by. P10 adds the D16 fields as an extra public column set with the 42703 missing-column fallback.
- EMPLOYER_JOB_COLUMNS (employer.ts only): the public columns + every D16 field + status, version, approved_version, submitted_at, edited_at, approved_at, review_note, created_at. Never reviewed_by.
- ADMIN_JOB_COLUMNS (admin.ts only): EMPLOYER_JOB_COLUMNS + posted_by, reviewed_at, reviewed_by.

## Employer states (D10) x write actions
| state | create draft / copy | edit | submit | pause / resume / close / reopen | delete (never-approved) |
| awaiting | yes | drafts, pending, rejected (it has no live ones) | yes, but at most 3 pending ("3 of 3 waiting for review" -> 409) | 403 | yes |
| verified | yes | yes | yes (at most 100 pending+open+paused) | yes | yes |
| rejected | 403 | 403 | 403 | 403 | 403 |
| suspended | 403 | 403 | 403 | 403 | 403 |
Reads (GET /jobs, GET /jobs/:id) work in every state. Total cap: 500 listings per account, drafts included (18).

## Owner actions (/api/employer/jobs...) x listing status
| status | PATCH (edit) | submit | pause | resume | close | reopen | DELETE | copy |
| draft | stays draft; only sent fields checked | -> pending (full check) | 409 | 409 | 409 | 409 | 204 | 201 draft |
| pending | stays pending, submitted_at = now | 409 | 409 | 409 | 409 (never approved text could be read by link) | 409 | 204 if approved_at is null, else 409 | 201 |
| open | deadline only -> stays open; any other field -> pending + submitted_at (sent_for_review: true) | 409 | -> paused | 409 | -> closed | 409 | 409 "Close it instead" | 201 |
| paused | same as open | 409 | 200 no change | -> open if approved_at is within 90 days and the deadline is empty or >= today; past deadline -> 400; otherwise (approved_at null or older) -> pending | -> closed | 409 | 409 | 201 |
| closed | 409 ("Reopen it, or Post again") | 409 | 409 | 409 | 200 no change | same rule as resume | 409 | 201 |
| rejected | stays rejected (fix, then submit) | -> pending (full check) | 409 | 409 | 409 | 409 | 204 if approved_at is null, else 409 | 201 |
- Deadline-only edit: today .. 1 year ahead (D3). The deadline is the only field outside version (SQL step 7).
- Full check on submit (D16): title, type, level, description, paid, apply_url required; min_age required when level is high-school or both; contract employment type + level high-school/both -> 400 (D15); a "costs money" pay line -> 400.
- copy: a new draft with the same fields, blank deadline, title unchanged (the PM's "Post again").
- The DB refuses an owner edit that leaves an open, paused or closed listing in that status (23514, constraint jobs_shown_means_approved: those three always hold the approved version). Routes must set status pending in the SAME update (closed: answer 409 before trying).
- After the P1 security fixes (2026-12-05): every new employer row starts as draft or pending (insert trigger); there is NO admin close (a takedown is review_job reject); paused/closed always have version = approved_version, so resume/reopen only check approved_at (90 days), the deadline, and that the employer is verified (the DB's open rules raise 23514 otherwise: turn that into "send to pending" or a 409, never a 500). Legacy paused/closed listings from before the migration have approved_at null, so they go to pending.
- changed_fields: review_job's approve (and an admin edit that counts as approved) saves approved_copy (jsonb of the listing fields, admin/employer-only column); GET /jobs and the admin queue compare the current fields against it to list which fields changed since the last approval (empty for never-approved listings).
- A takedown or suspension leaves listings 'rejected' with review_note; an employer may edit and resubmit a rejected one unless suspended.

## Admin actions (/api/admin)
| route | rule |
| GET /jobs?status=pending|open|paused|closed|rejected|reported | employer listings only, with company + employer_status, flags, open_reports count, edited_since_approval (version <> approved_version) |
| POST /jobs/:id/approve { version } | review_job(approve). false -> 409 "This changed while you read it. Reload." (stale, or not pending). 23514 from the open rules -> 409 "The company isn't verified". Own listing -> 403 |
| POST /jobs/:id/reject { version, note } | review_job(reject), note required (400 field note). Works on pending, open, paused, closed (a takedown) |
| PATCH /jobs/:id { version, fields } | admin edit: same field rules as owners, status unchanged, sets reviewed_at/reviewed_by (an open listing stays approved: SQL step 7). .eq('version', version) else 409. Logs job-edited |
| DELETE /jobs/:id | any employer listing: clear applications.link for that job_id first, then delete (applications.job_id is "on delete set null", so the link would stay otherwise). Logs job-deleted |
| GET /reports?status=open, POST /reports/:id/resolve { resolution: 'no-problem' | 'removed', note? } | P11 |

## Reports (P11, D9)
POST /api/reports { job_id, reason, details? }: logged in; 201 { report: { id } }, or 200 if this account already reported it; 404 unless the job is LINKABLE; 10 per day per account -> 429. When the third report from different STUDENT accounts lands on an OPEN employer listing: status -> pending, review_note "Hidden while we check reports", submitted_at = now; imported listings are never hidden this way. Admin resolve: no-problem (approve it again if it was hidden), removed (review_job reject), or suspend the company (set_employer_status).

## Listing text rules (P5, D14/D15/D17, listing-rules.ts)
- Any text field: emails, phone numbers and web links -> 400 naming the box ("Put the link in Apply link"). Must not trip on Node.js, B.S., a.m., 2026-2027, $25/hr, ZIP codes.
- apply_url: https only ("bakery.com" -> https://bakery.com/), no user@, a dot in the host, not an IP or localhost, no shorteners (bit.ly, tinyurl.com, t.co, goo.gl, ow.ly, is.gd, cutt.ly, rebrand.ly, rb.gy, shorturl.at, tiny.cc), no file downloads (.exe .apk .zip .dmg .msi), at most 500 letters.
- Title rule: keep the DB's NOT_FOR_OUR_STUDENTS list; the 400 names the word and suggests a rewording.
- Admin FLAGS (never block): scam phrases (fees, deposits, gift cards, wire/Zelle/Venmo/Cash App/crypto, SSN, bank or card numbers, ID numbers, WhatsApp/Telegram/Signal/Snapchat/"text me"), disguised contact ("name at gmail dot com", "(at)", "[dot]"), unpaid or unstated pay on a high-school listing, a form site as the apply link (docs.google.com/forms, forms.gle, forms.office.com, forms.microsoft.com, typeform, jotform), an apply link off the company website's domain.

## Order of work and what ships together
P5 (actions + rules) and P8 (create/edit/submit/copy) both live in employer.ts: one builder. P7 approve ships with or before P8 submit. Paused wording on Discovery (done in M3) before the first approval. Report button ships with the admin Reports tab (P11 + P12).

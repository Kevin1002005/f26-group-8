# Discussion round: QA on plan v1 (testability)

1. Pin down:
- Full transition table: status (draft, pending, open, paused, closed, rejected) x action (save, submit, edit reviewed field, edit instant field, pause, resume, close, reopen, delete, approve, reject, take down) x actor (owner awaiting/verified/rejected/suspended, other employer, admin, student, guest) -> resulting status + HTTP code.
- Review-trigger edits: A3 lists setting and pay fields as triggers; PM AC says setting and paid don't: pick one. A3 "start/end dates?": list instant fields exactly. Delete: PM = drafts, waiting, rejected; architect = never-approved only: pin it.
- Take-down must never end as closed (readable by link). C5/C9 decide paused/suspended by link and on tracker add. Reopen ">90 days": approved_at or last review?
- Counts: cutoff 5 (plan) vs 10 (PM); "week" needs a timezone (Boston); awaiting "up to 3": pending only or rejected too?; "3 student reports": distinct role='student' accounts, since the last approval? does resolving reopen?
- A11 text-link blocker needs a fixture list: "Node.js", "B.S.", "a.m.", "2026-2027", "$25/hr", ZIP codes must NOT be blocked; exact shortener + form-site lists.

2. Missed risks:
- Importer duplicate-skipping: aggregators skip, search services close, imported copies whose company+title match an open employer job: an approved look-alike "Google / Software Intern" could suppress the real imported listing.
- Tracker take-down matching by apply_url could blank other students' imported cards: match on job_id only.
- Employers on /discovery: /for-me needs a school level; employers (no student_profiles) get an empty list: use the guest path (GET /api/jobs).
- New columns in JOB_COLUMNS before the SQL runs -> public routes 500: test new code against the old schema.
- Existing tests asserting verify-opens / verified-goes-live (sql-check.mjs, routes.test.ts, job-cache.test.ts) need deliberate updates.
- posted_by removal: confirm Discovery and tracker never read it.

3. Harness order:
1) Before any builder: stack.mjs HEAD + Content-Range counts; SQL loading list as a parameter with a guard that every backend/sql file is loaded; createStudent/createEmployer/createAdmin; baseline employer-api-check.mjs recording today's behavior.
2) Same PR as the allowlist fix: tests for every non-public status on every read path.
3) Same PR as employer-portal.sql: sql-check additions, stack file list, fake-supabase changes (statuses, columns, gt/lte/not/and, rpc if set_employer_status is called that way).
4) Before onboarding UI: make-employer-e2e.mjs setup (sign-up mock, role accounts, keyboard/focus/contrast/width helpers).
5) Before any counter goes live: the canary test.

4. Acceptance criteria:
- Drafts: all hidden statuses x every read path (/picked, tracker add, web search, direct REST with the publishable key).
- Discovery timing: "on the next request, with the 5-minute cache on" (not "within 1 minute").
- Reopen: past deadline 400; counts toward caps.
- Suspend: which status listings take; lifting reopens nothing.
- Every /api/admin route 403 for employers and students.
- New: accessibility (one h1, labels, focus after each action, keyboard, contrast light/dark, 375px); an import run leaves employer rows unchanged; role choice survives confirm-email link and Google redirect.

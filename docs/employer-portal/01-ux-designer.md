# UI/UX Designer: employer and admin screens (Milestone 1 report, 2026-12-05)

Four things in today's frontend break the employer flow:
- RequireLogin.jsx sends every account without a finished student profile to /welcome (needsGuide from /api/student-profile/me): a new employer would be sent to the student guide on every page.
- Discovery.jsx treats every logged-in account as a student: an employer gets the "Where are you in school?" LevelPrompt and no jobs load until they answer.
- No per-listing review: POST /api/jobs makes a verified employer's job 'open' right away; verify_employer opens all pending jobs at once; nothing approves/rejects one listing.
- A listing without apply_url has no Apply button in Discovery, and there's no on-site applying.

## Flows
Employer sign-up:
1. /signup step 1: radio "I'm signing up as": A student (default) / An employer (hiring students). /signup?as=employer preselects; About links to it.
2. The choice survives the Google redirect and the confirm-email link: for employers, Google redirectTo and emailRedirectTo become /login?next=employer (pageAfterLogin in Login.jsx allowlists welcome|employer; employer -> /employer/setup). Email sign-ups also save options.data.signup_as='employer'. Welcome.jsx forwards signup_as==='employer' accounts to /employer/setup; guide step 1 gets "Hiring instead? Set up an employer account".
3. /employer/setup (employer's welcome guide): company name + required checkbox "I'm 18 or older and allowed to post for this organization" -> POST /api/auth/employer-request (only here). If the account already finished the student guide: warn that student tools go away, suggest a separate work account. Done screen: "Next: post your first listing" [Post a job] [Go to My listings].
4. Later logins go to /home, which sends student -> /discovery, employer -> /listings, admin -> /admin.

Employer home /listings: status banner (unverified: "ScoutSearch is checking {Company}. Your listings stay hidden from students until then. You can keep posting."; rejected: shows the reason; verified: "Company checked by ScoutSearch"). Groups: Waiting for review / Open / Closed (Closed in <details>).
Posting: /post-job -> submit -> unverified "Sent for review..." / verified "Posted. Students can see it now." -> back to /listings with role=status message.
Editing: /post-job/:id prefilled from /api/jobs/mine, PATCH; open listing warns "Changes show to students right away".
Closing open: inline confirm ("Students won't find it anymore; its link will say it's closed. You can't reopen it.") -> POST /:id/close. Closed: "Post again" -> /post-job?copy=id (deadline cleared). Open past deadline: tag "Deadline passed - hidden from the list".
Deleting pending: inline confirm -> DELETE. Pending never shows Close (server 409s).
Admin /admin: "Companies waiting" (company, person's name+email, requested date, their waiting listings) with Verify company (verify_employer, opens their waiting listings; status "Verified Acme. 3 listings are open. 2 companies left.") and Reject (optional reason). "Listings waiting": full details, apply link written out; Approve / Reject(reason); Approve disabled "Verify the company first" until verified. Checklist at top: website exists, email domain matches, link goes to company site, no fees, HS listings suitable for minors.
Students: employer listings look like other rows; "via ScoutSearch" -> "Posted on ScoutSearch"; pop-up line "Company checked by ScoutSearch. A real employer never asks you to pay or for your SSN to apply." Apply opens apply_url.

## Pages
/home (RoleHome in App.jsx), /employer/setup (EmployerSetup.jsx), /listings (MyListings.jsx), /post-job and /post-job/:id (PostJob.jsx, with a "How students will see it" preview), /admin (AdminReview.jsx).
New shared: src/data/my-account.js (F8): api('/auth/me') once per visit, cached as scoutsearch-account:<id> (forgetAccountCopies already clears scoutsearch-*:<id>); useMyAccount() -> { role, companyName, employerVerified, state }; homePageFor(role); becomeEmployer(name).
Changes: RequireLogin (only={[...]}, "Checking your account..." while unknown, wrong role -> homePageFor(role), guide redirect only for role student and never on /welcome or /employer/setup); student-only pages /applications /resume /my-info /welcome; NavBar per role (employer: My listings, Post a job, Opportunities; admin: Review, Opportunities); AccountMenu shows company + status or Admin; Login /discovery -> /home + next=employer; Welcome forwards employers/admins; Signup role choice and 18+ legal line for employers; About Home -> /home, "Hiring students? Post a listing" (after the merge is committed); Discovery (Roemer's page): non-students browse-only (isGuest = !account || role !== 'student'), NavBar for anyone logged in, hide Save for non-students, optional "Edit listing" when posted_by is you; Settings delete-account warning for employers; Privacy/Terms updates.

## Post a job form (maps to readJobFields)
title "Job title" req 150 (title rule error: "ScoutSearch only lists positions for high school and undergraduate students. Remove words like PhD, Master's, MBA, graduate."); type radios Internship/Co-op/Research position/Program req; level radios High school (13-18)/College/Both req (HS or Both shows minors note); setting Remote/Hybrid/On-site/Not sure; location 200; paid Yes/No (form-required); pay_text 100 (only if paid); deadline date min today (Boston); description textarea 5000 with counter (form-required); requirements one per line, 20 x 300; apply_url url https 500 (form-required). "Posting as {company}" read-only. Count with Array.from. Limits in data/employer-jobs.js. Map server 400 messages to boxes; 409 at top role=alert; 403 reloads role.

## Server routes needed
1. GET /api/admin/employers?status=pending -> { employers: [{ id, email, contact_name, company_name, company_website, employer_status, requested_at, waiting_jobs }] } (needs employer_requested_at; name from auth metadata)
2. POST /api/admin/employers/:id/verify -> { employer, opened } (rpc verify_employer; check the secret key can run it after the revoke; set posted_at=now() on opened jobs)
3. POST /api/admin/employers/:id/reject { reason? <=300 } -> { employer } (needs employer_status pending|verified|rejected and employer_note; then POST /api/jobs 409s)
4. GET /api/admin/listings?status=pending -> { jobs: [Job & { company }] }
5. PATCH /api/admin/listings/:id { status: 'open'|'rejected', reason? } -> { job } (409 if employer unverified; needs 'rejected' in jobs.status check + review_note, returned by /mine)
6. /api/auth/me also returns employer_status, employer_note
7. employer-request also accepts company_website (https, 200) and contact_name (100)
8. POST/PATCH /api/jobs 400s include field: '...' and plain-English messages

## Questions for Kevin (designer's defaults)
1. HS-open listings always need admin OK, even from verified companies; changing the apply link of such a listing sends it back to review: yes/yes.
2. Rejections keep a reason the employer sees: yes.
3. Employers 18+ checkbox; converting an in-use student account allowed with a warning recommending a separate work account.
4. Ask for company website: yes.
5. Apply link required: yes.
6. Report-this-listing button: later.

## Build order
Chunk 1 (foundation): my-account.js, EmployerSetup.jsx, RequireLogin, App.jsx (all routes at once + placeholder pages), NavBar, AccountMenu, Login, Signup, Welcome, CSS sections. About after the merge is committed.
Chunk 2 (employer pages, parallel after chunk 1): PostJob.jsx, MyListings.jsx, data/employer-jobs.js, CSS sections.
Chunk 3 (admin + student view, needs the new routes): AdminReview.jsx, Discovery.jsx changes (agree with Roemer), Settings + legal wording.
Shared files App.jsx/NavBar/AccountMenu only in chunk 1; each chunk adds its own index.css sections in different places.

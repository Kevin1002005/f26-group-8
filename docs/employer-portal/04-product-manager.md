# Product Manager (Milestone 1 report, 2026-12-05)

(The merge of Anthony-work is committed as 9d169d8 on Kevin-work; only About.jsx is uncommitted.)

## 1. MVP
IN: "I'm hiring" path at sign-up; company onboarding; employer states awaiting/verified/rejected/suspended; admin page; drafts + preview; per-listing admin review; listings in /discovery; close + reopen; Report listing.
LATER: native applications / any applicant data; engagement counts (views, saves, apply clicks); email notifications (Supabase free sender sends a few an hour); logos/uploads, public company pages, several people per company; auto-approval for trusted employers; a separate Pause state.
Why: reuses JB5, the Discovery card, Settings, the tracker; the team has never run moderation (the Feed was removed for lack of moderation).

Steps 1-12: (1) employer-request exists -> sign-up choice, 18+ checkbox, employers skip the student guide; (2) only company_name -> website (required), contact name/title, short description, location; (3) employer_verified bool -> employer_status 4 states + reason + banner; (4) SQL Editor only -> /admin page + routes, who/when; (5) none -> /employer with Overview, Listings, Post, Applicants, Company, Settings link; (6) POST /api/jobs -> form, apply_url required; (7) none -> 'draft' status on the server; (8) none -> preview from the real Discovery card/pop-up + submit route; (9) verified posts go live at once, verify_employer opens all -> each listing reviewed; (10) live jobs reach Discovery labelled "ScoutSearch" -> "Verified employer" label; (11) Save/Apply/Can I apply?/Best fit (after next AI tag run) -> Report listing; (12) edit/close/delete-while-waiting -> reopen, resubmit after rejection, edits send back to review.

## 2. Journeys
Employer: sign up "I'm hiring" -> company profile + 18+ -> dashboard "Waiting for verification" -> once verified: post, save draft -> preview, submit -> "Waiting for review" -> live or "Needs changes" with reason -> edit/close/reopen.
Admin: /admin -> employers queue (website, email domain) -> verify / reject with reason -> listings queue approve / reject with reason -> reports: take down or suspend employer (closes all listings).
Student: browse /discovery, "Verified employer" label -> Can I apply? -> Save or Apply (company site, moves to Submitted) -> Report.

## 3. Applicant model
External apply links only, no applicant data. Applicants tab explains: "Students apply at your link. ScoutSearch doesn't collect applications or share student information." Overview stats from data we have: counts of drafts/waiting/live/needs changes/closed + upcoming deadlines.
Native applications would break the About + Privacy Policy promise, need minors' resumes/contact to employers, parental consent (Terms has an open Review note), retention rules, moderated adult-minor contact.
Policy changes even for MVP: employer account data kept + admins see it; company name/website/description public on listings; employer posts sent to Gemini for tagging; sources list gains "employers posting directly, after an admin review"; reports + reporter kept, admins only, retention; export/delete cover company data + listings (delete cascades). Terms: employer terms (18+, accurate details, no fees, no SSN/bank, we can remove). About FAQ: "How we check employers"; "Employers can't see student profiles" stays true.
If anonymous apply-click counts later: say what's counted, not linked to the student, "fewer than 10" for small numbers.

## 4. Acceptance criteria
- Sign-up: new employer never sees the welcome guide, lands on /employer; can't finish without the 18+ box.
- Onboarding: no https:// website -> error next to the field; company name locked once verified.
- Verification: awaiting/rejected/suspended employer gets 403 on submit; rejected sees the reason.
- Drafts never appear in GET /api/jobs, /for-me, GET /api/jobs/:id for any user.
- Preview renders with the same component as the Discovery pop-up.
- Review: submitted listing hidden until approved; reject needs a reason the employer sees; changing title/description/requirements/level/pay_text/apply_url of a live listing sends it back; deadline/setting/paid don't.
- Discovery: within 1 minute of approval the listing appears with the label and an Apply link to apply_url.
- Manage: Close removes it from lists, its link shows "Applications closed"; Reopen with a future deadline and no content edits goes live without review; Delete only for drafts, waiting, rejected.
- Suspend: closes every live listing, blocks new submissions.
- Report: logged-in student can report once; appears in /admin.
- Applicants: no API route returns any student's identity/profile/resume/tracker entry to an employer.
- Stats: every Overview number matches a count from /api/jobs/mine.

## 5. Challenges / questions
Kevin: Pause = Close to students, ship Close + Reopen only; review every listing (settles D9); Applicants tab is an explanation only.
Security: GET /api/jobs/:id (jobs.ts ~1266) uses .neq('status','pending'): any new state (draft, rejected) would be public by link; must allow only open + closed. A taken-down scam needs a state not readable by link (closed is). Remove verify_employer opening all listings. apply_url on the company's site or known job board? Admin audit log; report rate limit; any student can turn into an employer.
DB: employer_status + listing states (draft, pending, open, rejected, closed), rejection_reason, submitted_at, reviewed_by, reviewed_at; company profile columns vs own table; on delete cascade on posted_by; grades/min age/cost as columns?; do drafts count toward the 100/500 limits?; use 'open' not 'published'.
Designer: plain status words Draft / Waiting for review / Live / Needs changes / Closed; empty state while waiting for verification; employer top bar; listings table at 375px; Applicants tab wording.

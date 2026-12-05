# Discussion round: Product Manager scope calls on plan v1

C3 analytics: yes, narrow. Weekly Apply-press count per listing; row = job id + week + count (no user id, no IP); the listing's own employer's presses don't count. Label "Apply button presses, not applications"; 0-4 -> "fewer than 5". Overview adds stats we already have (status, days live, days to deadline, review history). No views (counting guests opening listings is analytics). No save/Submitted counts (private tracker; DataPolicy.jsx:144 "Nothing you save is shown to other people"; Submitted only means the student pressed Apply). Counter ships last, only after Privacy Policy/Terms/About wording is live.

C8 contract: in, optional employment_type (full-time, part-time, contract). Contract refused for high-school and both listings (contractor gigs aimed at minors: common scam + labor-law problem).

Pause: in (dropping "Close + Reopen only"). Pause hides at once without review; resuming an unedited listing is instant. Paused by link: "Not accepting applications right now", no Apply (C9). Suspensions and takedowns use rejected (404 by link), never paused (C5).

Cuts/deferrals:
- A12 fields: ship only what Discovery shows or "Can I apply?" uses: employment_type, start/end dates, pay min/max/period, coop_term, schedule, eligible_years, apply_instructions. Defer department, responsibilities, skills, benefits, eligible_majors, min_experience, required_documents (AI tags cover skills/majors; fit.ts doesn't read them).
- Security: shadow copy (C1) and admin MFA (C6) right but later.
- C2: no work email required; flag free email domains (agree with FDE).
- C4: apply link required; a free Google/Microsoft Form counts. Email or written instructions put minors in adults' inboxes (the "text me" scam A11 blocks).
- Designer: keep the Report button (Feed was removed because nothing could be moderated); update flows that still say "verifying opens listings" and "edits show to students right away".

Missing from Kevin's steps 1-12: real grade + minimum-age fields for HS listings (step 10; A12 only has college years); company name + website lock once verified, admin changes them (step 2); "Post again" copies a listing into a new draft (step 12); "Deadline passed: hidden from students" label; a team contact email (legal.js + About still TO-DO; rejected employers + reporters need it): BLOCKS LAUNCH; employers can't post programs that charge students.

Acceptance changes vs 04:
Add: pause hides at once, no review; resume unedited instant; by link "Not accepting applications right now". Apply counter row = job id + week + count; 0-4 "fewer than 5"; own presses ignored. Contract + level high-school/both -> 400. Grades and minimum age appear in "Can I apply?". Renaming the company after verification -> 409. "Post again" -> new draft with blank deadline. posted_at = approval time. Stale version approve -> 409; admin can't approve their own listing. 3 different students' reports hide the listing and queue it. QA canary: no employer-reachable route returns student data.
Change: re-review trigger list follows Security's (includes setting, paid, location). Reopen needs review if edited, closed by an admin, or approved > 90 days ago.
Remove: "Reopening always goes live without review."

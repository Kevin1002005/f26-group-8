# Forward Deployed Engineer (Milestone 1 report, 2026-12-05)

## 1. Today's recruiter journey
1. About: headline "Find internships, co-ops, and research positions" (About.jsx:543); "Who it's for" only HS + college (600-631); FAQ "employers can't see student profiles" (178); no contact email (739 TO-DO). Dead end: no "For employers"/"Post a job" link.
2. Sign up: banner "Join now to find internships..." (Signup.jsx:45, 334); Name + Email only, no account type/company (365-427); legal line for students "13 or older" (552); Google button records no role (112-133); Supabase built-in sender few/hour (frontend/plans.md:380) -> confirm email may not arrive / "Too many sign-ups just now" (Signup.jsx:257). [Note from lead: Kevin moved Supabase email to Gmail SMTP on 2026-11-17, so the few-per-hour cap no longer applies.]
3. Confirm link -> /login?next=welcome (Signup.jsx:240) -> /welcome (Login.jsx:112-116); first Google login same (83-93).
4. Welcome guide: "Where are you in school?" required before Next (Welcome.jsx:157-160); only exit "Skip the guide" (188-210) -> /discovery.
5. Opportunities: school-level question blocks the page (Discovery.jsx:3663-3666): recruiter must claim to be a student.
6. Later logins: /discovery (Login.jsx:115); top bar Opportunities/My applications/Resume/My info (NavBar.jsx:48-59); menu Settings + Log out (AccountMenu.jsx:154-169); site never calls /auth/me (use-current-user.js:13-15). Dead end: no page calls employer-request, POST /api/jobs, /mine.
7. Delete my account silently deletes their jobs (cascade jobs.sql:38); warning lists "details, tracker, and resumes" (Settings.jsx:348).

## 2. JB5 rules that block/confuse
- Title rule (shared.ts:324, jobs.sql:115-116) refuses whole words grad, graduate, masters, MBA, PhD, doctoral: "Student Assistant, Graduate Admissions Office", "Undergrad RA, Graduate School of Engineering", "Grad Party Catering Helper", "Masters Swim Lifeguard", "Pre-Doctoral Summer Program for Undergrads", "High School Graduate Summer Helper". Message (jobs.ts:881) sounds like an accusation and doesn't name the word. It's also a DB check, so even an admin can't approve one. Fix: name the word, suggest a rewording; later send matching titles to review instead of refusing.
- No apply path without a website: apply_url optional (jobs.ts:973) but http(s) only, mailto refused (986, jobs.sql:81); no URL -> no Apply button (Discovery.jsx:1708) yet still says "You'll apply on X's own site" (1663). Fix: require one of URL / email / "how to apply" text; accept "bakery.com" by adding https://.
- Types: only internship, co-op, research, program (jobs.ts:41); no part-time/summer job; no start date, co-op term, hours.
- Errors use raw keys ("pay_text can be at most 100 letters", "level has to be one of: high-school, college, both", jobs.ts:891/904/987); stops at the first problem; no field in the JSON. Fix: { error, field }, plain words.
- Stale on go-live: posted_at set at submission (jobs.sql:126); verify_employer doesn't change it (roles.sql:44-48) -> "Posted 8 days ago" and sorted low; deadline can pass during review. Fix: posted_at = now() when a job opens; warn about close deadlines.
- Expired looks live: past-deadline job still "open" in /mine though hidden from students (backend/plans.md:205-206); dashboard must show "Expired".
- No pause/reopen/duplicate: PATCH can't change status (jobs.ts:1149), close only open (1183), delete only pending (1222). Annual summer role must be retyped.
- Company name permanent: no route to edit; asking again -> 409 "Only student accounts can ask..." (auth.ts:186).
- "Ask an admin for help" (jobs.ts:1068): no way to reach an admin.

## 3. Waiting for verification
Today a black hole: pending with no queue, no rejected state, no reason, no verified date, no notice; admin only via SQL (roles.sql:65-68); a rejected employer can keep posting into the void (100 jobs).
Show on every visit: status banner ("Under review since Dec 5. Usually takes 2 school days. Your 3 jobs go live together when you're approved."), what we check (website, business listing, campus department page) with a box to provide it, a team contact email.
Can do while waiting: finish/edit company profile incl. the name; draft, preview (exactly as students see it), submit, edit, withdraw jobs.
Watch out: verify_employer opens every 'pending' job; if drafts are 'pending', approving publishes half-written drafts. Drafts need their own status.
Finding out without paid email: check /auth/me on every load; one-time "You're verified, 3 jobs are live" banner (needs verified_at + a seen flag); rejected banner with reason + reply contact; the verifying admin sends a personal email from the team inbox; don't repurpose Supabase login templates.

## 4. Give-up reasons (ranked)
1. Can't find a way in (no employer welcome; sign-up drops them into a student quiz they must lie to pass).
2. Verification never resolves (no status/timeline/notice/contact).
3. Students can't apply without a website.
4. Real titles refused with a vague, accusing message.
5. Can't manage posts (no drafts/pause/reopen/duplicate, name typo permanent, stale on go-live).
Must-haves: "For employers" entry on About; role choice on Sign up that survives email confirm (user_metadata) and Google redirect; employers never see the guide or school question, land on /employer (RequireLogin + Login check role); company profile editable until verified (name, website optional, contact, about; don't require a company email domain: bakeries use Gmail); status banner + verified/rejected states with date + reason + team contact; every job has a way to apply (URL, email, or written instructions); post form with plain labels, errors by each field, a browser copy of what's typed (server may take a minute to wake), preview before submit; 'draft' separate from 'pending', plus reopen + duplicate; title-rule message names the word; delete-account warning mentions job posts.

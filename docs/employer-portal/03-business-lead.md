# Business Lead (Milestone 1 report, 2026-12-05)

(Featured listings / workshops / counselor outreach / grant ideas aren't in the repo or its git history; worked from the brief.)

## 1. First employers and why
Realistic first: people the team can reach, mostly around Boston: Northeastern and nearby labs (HS summer research, undergrad research), nonprofits/libraries/museums/youth programs, small local businesses (summer part-time), early startups from the Oasis/mentor network (co-ops). Big companies are already imported.
Why here: free; the one targeted way to reach high schoolers (Handshake is college-centric; Indeed/LinkedIn general); "Can I apply?" spells out eligibility -> fewer ineligible applicants. Can't promise reach (no user counts).
MVP must-haves: level (HS/college/both); minimum age and grades as REAL fields (today guessed from text in high-school.ts); schedule (season, hours/week, start date; not in the Job schema); paid/unpaid + pay; location + setting, deadline, plain requirements list; a way to apply: today no apply link -> no Apply button (Discovery.jsx:1708) and the DB refuses mailto: links; most small employers have no careers site -> require a link (a free form works) or a "How to apply" text.
Noise for now: logos, rich text, screening questions, ATS integrations, team seats, messaging students.

## 2. Onboarding promise (shown before posting, agreed to)
Free. A person checks your organization and each listing before students see it (can take a few days). Listings are public (no account needed; counselors share links). Many students are 13-17: follow child labor/work permit rules; say plainly when unpaid. Never ask students for money (fees, training, equipment) or SSN/bank/photos up front -> listing removed, account closed. You won't see student profiles/resumes/contact details; students apply on your site or form. Close the listing when filled.
Gap: jobs.ts:1081 makes a verified employer's posts live immediately and edits skip review; with minors: review every HS-open listing (D9) and re-review on description/requirements/pay/apply link change.

## 3. Dashboard worth coming back to (real data only)
- Each listing's status in words: Waiting for review / Live / Closed / Not approved (with reason); posted date; days left to deadline; "Hidden: deadline passed".
- Student interest: "Saved by N students" and "N moved it to Submitted", from the applications table; current counts, never names; "fewer than 5" for small numbers; labeled honestly (not views, not confirmed applications).
- Preview as a student: the listing with its "Can I apply?" lines and AI-tagged majors/skills.
- On close: "Did you fill it? Through ScoutSearch / elsewhere / not filled", labeled as employer-reported.
- No views/impressions (needs tracking the policies rule out).
Follow-ups: one line in DataPolicy.jsx:144 (employers see counts, never who); fix frontend/plans.md:491 note about job owners seeing "who saved their job" (contradicts the promise).

## 4. Monetization later: design now
Featured = paid placement; About FAQ promises "no ads" (About.jsx:178): change it and settle who can legally accept money before selling anything. Free now: PRODUCT.md rule that Best fit / Picked for you / "Can I apply?" never depend on payment, anything paid labeled and separate; an organizations table (name, website, kind business|nonprofit|lab|school|government, who verified when): today company name sits on the person's profile and listings are deleted with the recruiter's account; "kind" lets nonprofits/labs stay free later; an approvals log (who approved what, when); Events with a host organization (sponsored workshops later); the section 3 counts give the grant application honest evidence.

## 5. Wording
About "For employers": "Hiring high school or college students? Post internships, co-ops, and research positions on ScoutSearch for free. A person on our team checks every employer and listing before students see it. Students apply on your own site, and you won't see their profiles. Many students here are under 18, so listings must follow child labor rules and can never ask students to pay. ScoutSearch is new and run by students, so we can't promise how many people will apply yet." Button: "Sign up as an employer".
Sign-up choice: "Who are you signing up as?" Student: "I'm in high school or college and looking for opportunities." Employer: "I want to post a position for students. We'll check your organization before your listings go live." Note: "Parents and counselors don't need an account. Anyone can browse Opportunities."
FAQ "Is ScoutSearch free?" -> "Yes, for students and for employers."

## 6. Challenges
- Applicants view (F13): ScoutSearch doesn't take applications; breaks the promise to parents. Cut it.
- Analytics charts: no trackers; small numbers mislead.
- "Verify once, then post freely": see 2.
- Employers starting as student accounts: they'd go through the student guide and carry tracker/resume data; give them their own path at sign-up.
- Tuition-charging "program" listings: don't let employers post them in the MVP (collides with "never ask for money").
- Self-serve growth first: first 10-30 employers come through personal outreach; verifying by hand in the SQL Editor is OK for that group; build the admin review page before wider outreach.

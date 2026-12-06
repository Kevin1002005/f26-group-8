# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Students (primary):** high school and college students looking for their first or next internship, co-op, research position, or pre-college program. Many have never applied for a job before.
- **Parents and counselors:** help students look. They can browse Opportunities without an account, and the About page answers their questions (cost, safety, and what employers can see).
- **Guests:** anyone without an account. They can browse Opportunities and open a listing's apply link. Saving jobs, Best fit, and Picked for you need an account.
- **Employers (job listers):** companies and organizations posting positions. A student account can ask to become an employer by giving a company name, and every post stays hidden from students until an admin verifies the company. The backend for this is built and tested; the employer pages are not built yet.
- **Admins:** verify employers (the `verify_employer` function in `backend/sql/roles.sql`, run in the Supabase SQL Editor) and edit, close, or remove any job through the API. There is no admin page yet.

## Product Purpose

ScoutSearch is a job board, "Indeed for students," where high school and college students find internships, co-ops, research positions, and pre-college programs that fit their needs and interests. It is an Oasis @ Northeastern student project built by a team with a mentor. Success means a student who lands on the site understands what it is for, signs up, and finds opportunities they are actually eligible for.

## Positioning

It includes high school students, who most job boards and college career sites leave out, alongside college students looking for co-ops and internships. High school and college students each get their own view of Opportunities, and high school programs can be filtered by grade, age, and cost.

It tells each student whether they can apply, not just what's open: every listing has a "Can I apply?" checklist and a Best fit score with its reasons, built from the student's own profile and resume.

## Operating Context

- **Front door:** the About page is public, and `/` redirects to `/about`. It shows a made-up example search, labeled as examples, and an FAQ covering cost, signing up under 18, safety, and terms like "co-op".
- **After signing up:** new accounts go through the welcome guide (`/welcome`) until they finish or skip it, then land on Opportunities.
- **Navigation:** the top bar links to Opportunities, My applications, Resume, and My info. Settings and Log out are in the account menu.
- **Applying:** Apply opens the hiring organization's own site; ScoutSearch doesn't take applications itself. Students track their progress in the Application tracker, in three columns: saved, preparing, and submitted.
- **Listings:** imported automatically every 6 hours from company job boards, government sources, and community-maintained GitHub lists (`backend/src/job-sources/`), and on demand with the Refresh button on Opportunities. Students can also have an AI search the web for more; only postings confirmed on the hiring site are kept.
- **Accounts:** Google sign-in only ("Continue with Google"), through Supabase Auth. There are no passwords to make or reset (decided 2026-12-06). Profiles, resumes, and the tracker are saved to the account and are the same on every device.

## Capabilities and Constraints

**Built:**

- Opportunities (`/discovery`): search; filters for major, eligibility, location, pay, posting date, deadline, keywords, and hidden companies; sorting; Best fit; Picked for you; Can I apply?; New since your last visit; and Search the web.
- Application tracker (`/applications`, "My applications" in the top bar).
- Resume builder (`/resume`): up to five resumes, printable to PDF. The layout is based on Jake's Resume (MIT license, notice kept in `frontend/public/resume-template-license.txt`).
- Welcome guide and My info (`/welcome`, `/my-info`).
- Settings: account, appearance, accessibility, Download my data, and Delete my account.
- Privacy Policy, Cookie Policy, and Terms of Service.
- The employer and admin API (no pages yet).

**Planned, not built** (`frontend/plans.md`): employer pages (a Student or Employer choice at sign-up, Post a job, and an Applicants view), an admin review page, Events and calendar, a resume and co-op help guide, and ScoutCoach AI suggestions.

**Removed:** the Feed, Network, Messages, and public Profile pages were taken out in November 2026, along with everything posted to the Feed, because there was no way to moderate posts. `/profile` and `/editprofile` redirect to My info, and `/feed` redirects to Opportunities.

**Constraints:**

- The budget is $0, so everything runs on free plans: the Render backend sleeps when nobody is using it, and the AI and job APIs use free keys with daily limits.
- No cookies, analytics, ads, or trackers, and fonts are self-hosted. Adding any of these means updating `frontend/src/data/legal.js` and the policy pages first, and anything optional needs a real consent choice before it loads.
- Employers can't see student profiles (the About page promises this). A future Applicants view would have to revisit that promise and the Privacy Policy.
- Only public job posts and a student's typed search words are sent to the AI, never anything from their profile.
- Passwords go straight to Supabase Auth, which stores only hashes. ScoutSearch's own backend never receives them.

**Confirmed by the team (2026-10-18), still true:** ScoutSearch is free, and students under 18 can sign up. (An 18+ age check was added and then removed in November 2026.)

**Terminology:**

- **Opportunities:** the listings page, at `/discovery`.
- **My applications:** the top-bar name for the Application tracker.
- **Best fit**, **Picked for you**, **Can I apply?**, **Search the web:** features on Opportunities.
- **My info:** the student's private profile. **Welcome guide:** the onboarding flow that fills it in.
- **ScoutCoach:** the plans' name for resume help, starting with the Resume builder.
- **Employer:** the role name in code for job listers.

**Open decisions** (`frontend/plans.md`): the permissions table (D2), whether ScoutCoach's AI fits the $0 budget (D3), owners for the unassigned new pages (D4), and whether listings for high schoolers need an admin's OK before students see them (D9).

## Brand Commitments

- Name: ScoutSearch. Credit line: "A Northeastern Oasis Project". The About page also says "Free to join" and "Made for Students by Students".
- Colors: every color comes from the variables at the top of `frontend/src/index.css`, in a light set and a dark set, with Mint and Lavender palettes available in Settings. The default look (the November 2026 revamp) keeps one strong blue for the main actions.
- Voice: plain language a high schooler can follow, with job terms explained (the About FAQ explains co-ops and research positions).

## Evidence on Hand

- **Real listings:** Opportunities shows real jobs imported into the Supabase `jobs` table from about 690 company job boards plus government and community sources.
- **Made-up examples:** the About page's example search (`exampleSearches` in `frontend/src/pages/About.jsx`) is made up and labeled as examples. The Resume builder opens with a made-up example resume.
- **None yet:** user counts, outcomes, testimonials, partner organizations, or employers posting on the site. Never invent numbers, partners, or reviews.

## Product Principles

1. Be honest about what's real: Opportunities shows real listings, and anything made up (like the About page's examples) is clearly labeled as an example.
2. Speak to high schoolers as clearly as to college students; assume no job-search experience.
3. Accessibility is not optional; it is part of the product.
4. One obvious next step on every screen.

## Accessibility & Inclusion

WCAG 2.2 AA is required: text contrast of at least 4.5:1, visible keyboard focus, labeled controls, correct heading order, and motion only inside `prefers-reduced-motion: no-preference`. Settings adds options on top of that: text size, high contrast, more text spacing, underlined links, reduced motion, and a stronger keyboard outline. The team is learning, so code is heavily commented in plain language.

# 🔎 ScoutSearch

![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)
![Express 5](https://img.shields.io/badge/Express-5-000000?logo=express&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-backend-3178C6?logo=typescript&logoColor=white)
![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20Auth-3FCF8E?logo=supabase&logoColor=white)
![Node.js 22+](https://img.shields.io/badge/Node.js-22%2B-5FA04E?logo=nodedotjs&logoColor=white)
![WCAG 2.2 AA](https://img.shields.io/badge/WCAG-2.2%20AA-2A5BD7)

> *Internships, co-ops, research positions, and pre-college programs for high school and college students, in one accessible place.*


## 🌟 Highlights

- **Real openings, kept current.** Listings come from about 690 company job boards, federal and research programs, and community internship lists, refreshed every 6 hours.
- **Built for high schoolers too.** High school and college students each get their own view, and high school programs can be filtered by grade, age, and cost.
- **Know whether you can apply.** Every listing has a *Can I apply?* checklist and a *Best fit* score with its reasons, built from your profile and resume. *Picked for you* suggests three listings at a time.
- **Search the web.** An optional AI search finds more postings and keeps only the ones it can confirm on the hiring company's own site.
- **Track and prepare.** An Application tracker (saved, preparing, submitted) and a Resume builder with up to five resumes, each printable to PDF.
- **Private by design.** No cookies, analytics, ads, or trackers. Download or delete your data at any time.
- **Accessible.** Every page targets [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/), and Settings adds text size, high contrast, text spacing, and reduced motion.


## ℹ️ Overview

Most job boards and college career sites leave high school students out, and many students have never applied for a job before. ScoutSearch is a free job board that meets them where they are. It gathers internships, co-ops, research positions, and pre-college programs in one place, explains in plain language what each one asks for, and shows every student which openings they're actually eligible for. College students looking for co-ops and internships get the same tools.

Under the hood, a React app on Vercel talks to an Express and TypeScript API on Render, with data and logins in Supabase. A scheduled GitHub Actions job imports new listings, and an optional AI model tags each one with the majors and skills it fits. Employer accounts, where companies post their own jobs, have their own pages: an admin checks each organization and approves every listing before students see it.


### ✍️ Authors

ScoutSearch is built by Group 8 of [Oasis @ Northeastern](https://github.com/Oasis-NEU) (Fall 2026), a team of students working with a mentor. See everyone who has worked on it on the [contributors page](https://github.com/Oasis-NEU/f26-group-8/graphs/contributors).


## 🚀 Usage

1. **Look around first.** Open Opportunities and browse real listings without an account. The About page walks through an example search.
2. **Sign up** with Google (the only way in). A short welcome guide asks for your school, grade or year, major, and what you're looking for.
3. **Find your matches.** Filter, sort by Best fit, read why each listing matches you, and check *Can I apply?* before you start.
4. **Save and apply.** Save a listing to your tracker. Apply opens the company's own site, and you move the card from saved to preparing to submitted.
5. **Build your resume.** Fill in the Resume builder, keep a version for each kind of job, and download it as a PDF.


## ⬇️ Installation

ScoutSearch is a website, so students don't install anything. To run your own copy, you need:

- Node.js 22 or newer, and npm (Windows, macOS, or Linux)
- A Supabase project (the free plan works)

Before the first run, set up the database and the two settings files as described in [DEVELOPMENT.md → Getting started](DEVELOPMENT.md#getting-started). Then:

```bash
git clone https://github.com/Oasis-NEU/f26-group-8.git
cd f26-group-8

# terminal 1: the API, on http://localhost:3000
cd backend && npm install && npm run dev

# terminal 2: the website, on http://localhost:5173
cd frontend && npm install && npm run dev
```


## 💭 Feedback and Contributing

Found a bug or have an idea? [Open an issue](https://github.com/Oasis-NEU/f26-group-8/issues) and tell us what happened or what you'd like to see.

Team members: [DEVELOPMENT.md](DEVELOPMENT.md) covers setup, the API, the job importer, deployment, and how we work (branches, checks, and code style). Work is split by feature, and owners are listed in [`backend/plans.md`](backend/plans.md).

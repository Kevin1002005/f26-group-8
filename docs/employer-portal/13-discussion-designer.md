# Discussion round: UX Designer, screens updated to plan v1

Shell: every /employer page has a section menu (left column; tabs on phones): Overview, My listings, Post an opportunity, Applicants, Company profile, Account settings (= link to /settings, whose delete-account warning now names job listings). Status banner above every page.

Status banner (from /auth/me, read out only when it changes):
- Awaiting: "We're checking {Company} (since Dec 5, usually 2 school days). You can write drafts; submitted listings go live after both checks." + what we check + team email.
- Verified: one-time "You're verified" (seen flag in this browser), then a small "Verified employer" badge.
- Rejected: the reason + "Fix your company profile and ask again" + contact.
- Suspended: "ScoutSearch paused your account. Your listings are hidden." Read-only + contact.

Status words (word + icon, never color alone) and buttons:
Draft: Edit, Preview, Submit, Delete | Waiting for review: Preview, Back to draft | Live: View on Opportunities, Edit, Pause, Close, Duplicate | Expired (live, deadline passed; computed on the page): same as Live | Paused: Resume, Edit, Close | Closed: Reopen (says whether it needs review), Duplicate | Needs changes (reason): Edit and resubmit, Delete | Taken down: none.

Overview: number boxes from /mine (Live, Waiting, Needs changes, Drafts, Closed); "Deadlines in the next 14 days"; one next-step card. Loading: placeholder boxes with spoken text; error: message + Try again; empty: "Post your first opportunity".

A3 warning: editing a Live or Paused listing shows a note at the top; on Save, if a reviewed field changed, a dialog names the fields ("These changes take the listing off Opportunities until we check it again. Changing only the deadline keeps it live.") [Send for review] [Keep editing].

Post form (/employer/post, /employer/listings/:id/edit): section links at the top; Save draft any time; browser copy of what's typed (server can take a minute to wake); errors by each field + a linked list at the top. Sections: 1 Basics (title, kind, department, who can apply, description, responsibilities one per line, skills); 2 Employment (employment type, setting, location, schedule, start/end dates, duration weeks); 3 Compensation (paid required, pay range + period, other pay text, benefits); 4 Co-op and eligibility (co-op term for co-ops, eligible years, majors, minimum experience); 5 Application (apply link required, instructions, documents checkboxes, deadline, qualifications). Preview = the real Discovery pop-up, moved to components/OpportunityDialog.jsx (Roemer to agree first).

Applicants: "Students apply on your link. ScoutSearch never collects applications or shares student information." If A10 counters ship: weekly Apply presses per listing, "fewer than 5" below 5. Tip: add ?ref=scoutsearch to your link so your own hiring system counts students who came from us.

Company profile: each field tagged "Shown to students" or "Only ScoutSearch sees this" (business email, phone, contact name are ScoutSearch-only). Name editable until verified, then "Ask us to change it". Preview of the "Posted by" line.

Admin /admin, three tabs with counts: Companies (website, email domain, flags as text; Verify, Reject with reason, Suspend); Listings (full text, apply link written out, flags, which fields changed on re-review; Approve, Needs changes with reason; "This changed while you read it. Reload."); Reports (listing, reason, count; Dismiss, Take down, Suspend company). After each action a status line says what happened and focus moves to the next item.

FDE must-haves taken: "For employers" on About; role choice survives confirm-email + Google; employers never see the student guide/school question, land on /employer; company profile editable until verified, website optional (or "Where can we check you?" text), no work-email-domain rule; banner with date, reason, contact (Kevin must give a team email); plain labels, errors by field, browser copy, preview; Draft separate from Waiting; Reopen + Duplicate; title error names the word; delete-account warning mentions listings; Expired shown.
Partly taken: "every job has a way to apply": Apply needs a link; form accepts "bakery.com" (adds https://) and suggests a free Google Form; NO apply-by-email (moves minors into unmoderated private contact; A11 already blocks emails in text).

Needed from the server: /mine sends changed_fields and submitted_at per listing; /me sends verified_at.

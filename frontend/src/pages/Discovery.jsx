// Discovery.jsx is the Discovery page (yoursite.com/discovery).
// It shows real internships, co-ops, research positions, and programs.
// The jobs come from our backend (GET /api/jobs/for-me), which gets them from
// company job boards (Greenhouse, Lever, Ashby, SmartRecruiters, Workable), lists
// like SimplifyJobs, USAJOBS, JSearch, and Adzuna. See backend/src/jobs.ts.
// The backend does the filtering, sorting, and "best fit" scoring (backend/src/fit.ts)
// across every job, and sends 50 at a time, one page each (Previous and Next
// under the table go to the page before or after it).
// Anyone can open it without an account: guests see the public list (GET /api/jobs)
// with fewer filters, and no parts that need an account (see "Guests" below).
// A link can set "Who it's for": /discovery?level=high-school (or college).
// The styles for this page are in index.css, under "Discovery page".
//
// Since the 2026-11 revamp it's laid out like a dashboard, one column:
//   1. DiscoveryHeader   the title, one sentence, and the search bar
//   2. PickedForYou      "Picked for you": 3 cards picked from your profile (step 5)
//   3. SummaryBoxes      three number boxes: open to you, due soon, on your tracker
//   4. TypeTabs + Sort   tabs (All, Internship, Co-op, Research, Program), Sort, and Refresh
//                        (high schoolers also get "By kind / One list", ViewSwitch)
//   5. FilterBar         "For your major", who it's for, where, posted, deadline, paid,
//                        experience, verified employers only, and "More filters" (must
//                        mention, leave out, city, hidden companies). High schoolers get
//                        their own filters
//   6. ResultsSection    the table: one row per opportunity (OpportunityRow), and Previous / Next.
//                        High schoolers see KindGroups instead on the All tab: cards
//                        (OpportunityCard) grouped into Programs, Internships, and Research
//   7. ProfileTip        a one-line tip under the table
//
// The Discovery function at the bottom remembers the search, the tab, the sort, and
// the filters (with useState), and asks the backend again whenever one changes.

// useState lets the page remember a value and redraw itself when it changes.
// useRef keeps a reference to something on the screen (here: each row's pop-up,
// so its buttons can open it).
// useEffect runs code after the page is drawn (here: getting the jobs, and opening a pop-up).
// useId makes an id no other part of the page has (the "Can I apply?" lists use it).
import { useEffect, useId, useRef, useState } from "react";
// Link goes to another page of the site without reloading everything.
// useSearchParams reads the extra info at the end of the address, like the
// "?job=..." in "/discovery?job=..." (a shared link to one job), or "?level=..."
import { Link, useSearchParams } from "react-router";
// NavBar is the bar across the top of the page. It lives in its own file
// (components/NavBar.jsx) because every page uses it.
import NavBar from "../components/NavBar.jsx";
// For guests' simpler top bar (GuestBar below): the logo, and the sun/moon button
import SiteLogo from "../components/SiteLogo.jsx";
import ThemeToggle from "../components/ThemeToggle.jsx";

// api() is how pages talk to our backend (src/api.js).
// canRetry says if a failed request is worth sending again (the server was busy
// or waking up), for "Picked for you"
import { api, canRetry } from "../api.js";
// Your profile, for "For your major" and high school or college (data/profile.js),
// and saving that choice (LevelPrompt). And the "undecided" choice (data/majors.js)
import { latestProfile, saveProfile, useMyProfile } from "../data/profile.js";
// When you last opened Opportunities, for "3 new matches since your last visit" (data/last-visit.js)
import { previousVisit } from "../data/last-visit.js";
import { undecided } from "../data/majors.js";
// accountKey keeps each account's hidden companies apart on a shared computer, and
// useLoggedInId says who's logged in (null for a guest, see "Guests" below) (login-status.js)
import { accountKey, loggedInId, useLoggedInId } from "../login-status.js";
// useMyAccount says what kind of account is logged in: a student, an employer, or
// an admin (data/my-account.js). Employers and admins browse the guest way (see "Guests" below)
import { useMyAccount } from "../data/my-account.js";
import { reportListing, reportReasons } from "../data/reports.js";
// isPastDeadline says if a job's deadline has gone by (it then says "Closed").
// isDueWithin says if it's due in the next few days, and initialsOf makes the "GL" for a logo.
import { initialsOf, isDueWithin, isPastDeadline } from "../data/opportunities.js";
// The Application tracker's list, saved with your account (src/data/tracker.js):
// the helpers that add a job to it (or take it off, or mark it applied), useTrackerItems (the list,
// redrawing the page when it changes), useTrackerSync (syncs with your account
// when the page opens), and trackerJob, which finds the job behind each saved item.
// addToPrepList and isOnPrepList are the prep list ("Add to my prep list" in "Can I apply?")
import { addToPrepList, addToTracker, isOnPrepList, markApplied, removeFromTracker, trackerJob, useTrackerItems, useTrackerSync } from "../data/tracker.js";

// The tabs across the page. "All" shows everything; the rest match the
// "type" of each opportunity (the same four types the database allows).
const tabs = ["All", "Internship", "Co-op", "Research", "Program"];

// ---------- Turning backend jobs into what this page shows ----------

// The database writes types in lowercase ("co-op"); the tabs show them capitalized.
const typeNames = {
  internship: "Internship",
  "co-op": "Co-op",
  research: "Research",
  program: "Program",
};

// Where each job came from, in words students know. Every outside job has to
// say where it's from (backend/plans.md: "Every outside job shows its source").
const sourceNames = {
  employer: "ScoutSearch",
  greenhouse: "Greenhouse",
  lever: "Lever",
  usajobs: "USAJOBS",
  adzuna: "Adzuna",
  jsearch: "JSearch",
  simplify: "SimplifyJobs",
  ashby: "Ashby",
  smartrecruiters: "SmartRecruiters",
  workable: "Workable",
  nsf: "NSF ETAP",
  precollege: "precollege-finder",
  vanshb03: "the vanshb03 list",
  co0oper: "the CO0Oper list",
  speedyapply: "SpeedyApply",
  // found by "Search the web" (WebSearch below), then checked on its hiring site
  web: "AI web search",
};

// The tab names as the backend writes them (the other way round from typeNames)
const typeValues = { Internship: "internship", "Co-op": "co-op", Research: "research", Program: "program" };

// Turns one job from the backend into the shape the rest of this page uses.
// The names on the left are what the table and the pop-up read; the names on
// the right are the backend's (see JOB_COLUMNS in backend/src/jobs.ts).
// "??" means "if this is missing (null), use the thing on the right instead".
// The employer and admin previews use this same public presentation.
// eslint-disable-next-line react-refresh/only-export-components
export function toOpportunity(job) {
  const employerPosted = job.source === "employer";
  return {
    id: job.id,
    // "Greenline Labs" -> "GL", for the square logo
    initials: initialsOf(job.organization),
    title: job.title,
    organization: job.organization,
    type: typeNames[job.type],
    place: job.location ?? (job.setting === "remote" ? "Remote" : "Location not listed"),
    deadline: job.deadline, // can be null: many jobs don't list one
    description: job.description ?? "", // the whole description, for the pop-up
    tags: [], // the backend doesn't have skill tags yet
    pay: employerPosted ? listingPay(job) : job.pay_text, // can be null
    requirements: Array.isArray(job.requirements) ? job.requirements : [],
    employerPosted,
    verifiedEmployer: employerPosted && job.status === "open",
    listingDetails: employerPosted ? listingDetails(job) : [],
    applyUrl: job.apply_url, // the original posting; Apply opens it
    // "open", or "closed" once the company took the posting down. The list only has open
    // jobs, but a job opened from a link ("?job=...") can be closed (see isClosed below),
    // or "paused" (its employer stopped it for now, see isPaused below)
    status: job.status ?? "open",
    source: sourceNames[job.source] ?? job.source,
    // When the company posted it (an ISO time), or null if its job site didn't say.
    // addedAt is when ScoutSearch first saved it, shown only when postedAt is missing
    postedAt: job.posted_at ?? null,
    addedAt: job.created_at ?? null,
    // How well it fits you: { score (0-100, or null if your profile doesn't say
    // enough yet), reasons ["Fits your major...", ...] } (backend/src/fit.ts)
    fit: job.fit ?? null,
    // "Can I apply?": each thing the job asks for, marked from your profile and
    // resume (checklistFor in backend/src/fit.ts, shown by ApplyChecklist).
    // Only items with words and one of the four known marks are kept, so an odd
    // answer can't break the pop-up. null when there isn't one: guests, and a
    // job opened from a link (see checklistOf below)
    checklist: checklistOf(job),
  };
}

// The employer form can provide a pay range, even when its pay text is blank.
function listingPay(job) {
  if (job.pay_text) return job.pay_text;
  const currency = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2 });
  const range = [...new Set([job.pay_min, job.pay_max].filter(Number.isFinite))];
  if (range.length) {
    const amount = range.map((value) => currency.format(value)).join(" to ");
    return amount + (job.pay_period === "total" ? " total" : job.pay_period ? " per " + job.pay_period : "");
  }
  if (job.paid === true) return "Paid";
  if (job.paid === false) return "Unpaid";
  return null;
}

function readableChoices(values) {
  if (!Array.isArray(values)) return null;
  return values.map((value) => value.startsWith("grade-")
    ? "Grade " + value.slice(6)
    : value.replaceAll("-", " ")).join(", ");
}

// Student-facing listing fields only. Empty sections stay out of the dialog.
function listingDetails(job) {
  const when = (date) => date ? formatDate(date, { month: "short", day: "numeric", year: "numeric" }) : null;
  return [
    ["School level", {
      "high-school": "High school", college: "College", both: "High school and college",
    }[job.level]],
    ["Department", job.department],
    ["Work setting", { "on-site": "On-site", remote: "Remote", hybrid: "Hybrid" }[job.setting]],
    ["Employment type", { "full-time": "Full-time", "part-time": "Part-time", contract: "Contract" }[job.employment_type]],
    ["Start date", when(job.start_date)],
    ["End date", when(job.end_date)],
    ["Schedule", job.schedule],
    ["Duration", job.duration_weeks == null ? null : job.duration_weeks + (job.duration_weeks === 1 ? " week" : " weeks")],
    ["Co-op term", job.coop_term],
    ["Eligible school years", readableChoices(job.eligible_years)],
    ["Minimum age", job.min_age == null ? null : job.min_age + " years"],
    ["Eligible majors", readableChoices(job.eligible_majors)],
    ["Minimum experience", job.min_experience_years == null ? null : job.min_experience_years + (job.min_experience_years === 1 ? " year" : " years")],
    ["Responsibilities", job.responsibilities],
    ["Skills", job.skills],
    ["Benefits", job.benefits],
    ["Required documents", readableChoices(job.required_documents)],
    ["How to apply", job.apply_instructions],
  ].filter(([, value]) => value && (typeof value === "string" || Array.isArray(value) && value.length > 0));
}

// The checklist of a job from the backend, keeping only items with words and
// one of the four known marks (checkWords, under "Can I apply?" below), or null
// if there's nothing to show
function checklistOf(job) {
  if (!Array.isArray(job.checklist)) return null;
  const kept = job.checklist.filter((item) => item && typeof item.text === "string" && Object.hasOwn(checkWords, item.status));
  return kept.length > 0 ? kept : null;
}

// Asks the backend for one page (50) of the jobs that pass the filters, and
// turns each one into the page's shape. path is which list and the filters,
// written the way a web address carries them: "/jobs/for-me?type=co-op&sort=fit"
// for a logged-in student (see queryFor below), or "/jobs?type=co-op" for a
// guest (the public list, see guestQueryFor below).
// It's "async", so it hands back a promise: the page arrives a moment later.
// Gives back { list, total (how many match in all, or null when the backend
// doesn't say), more (true if there's another page), major (your major, from
// your profile), majorIgnored (true if "For your major" was skipped, because
// the backend has no words to look for in the major you typed, see FilterBar),
// near (where the "City or state" box was found on the map, or null),
// suggestions (ways to see more when only a few match, see MoreSuggestions),
// hiddenForExperience (how many jobs "Hide jobs that ask for experience" left
// out, or null when the backend doesn't say), nearMe (the city on your profile
// that "Near me or online" uses; null when your profile has no city we can find,
// and undefined when the backend doesn't say at all, like the guests' list),
// grade (a high schooler's grade, from the class year on their profile, or null),
// gradeIgnored (true when "My grade" was skipped because we can't tell your grade) }
async function fetchPage(path, page) {
  const body = await api(path + (page > 1 ? "&page=" + page : ""));
  // Our backend always sends a list. Anything else didn't come from it
  if (!Array.isArray(body.jobs)) {
    throw new Error("Couldn't reach the server. Try again in a minute.");
  }
  return {
    list: body.jobs.map(toOpportunity),
    // The public list (guests) sends only the jobs: no total, and a full page
    // of 50 means there may be more after it (backend/src/jobs.ts)
    total: typeof body.total === "number" ? body.total : null,
    more: typeof body.more === "boolean" ? body.more : body.jobs.length >= 50,
    major: body.major ?? "",
    majorIgnored: body.major_ignored === true,
    near: body.near ?? null,
    suggestions: Array.isArray(body.suggestions) ? body.suggestions : [],
    hiddenForExperience: typeof body.hidden_for_experience === "number" ? body.hidden_for_experience : null,
    // "in" checks if the answer has near_me at all, so a null (no city) stays
    // different from "the backend didn't say" (undefined)
    nearMe: "near_me" in body ? body.near_me : undefined,
    grade: typeof body.grade === "number" ? body.grade : null,
    gradeIgnored: body.grade_ignored === true,
  };
}

// The filters before you change any (see FilterBar). within is how many miles
// around the city in "City or state" (25, like most job sites start at).
// The last five are on/off: "Hide jobs that ask for experience" (college
// students), the high schoolers' "Free or paid only", "Near me or online",
// and "My grade" (their "Deadline soon" is deadline: "soon"), and "Verified
// employers only" (everyone, guests too)
const noFilters = {
  level: "",
  setting: "",
  posted: "",
  deadline: "",
  paidOnly: false,
  include: "",
  exclude: "",
  location: "",
  within: "25",
  hideExperience: false,
  freeOrPaid: false,
  nearMe: false,
  myGrade: false,
  // NEW 2026-12-06 (Anthony): only jobs an employer posted on ScoutSearch
  // (the employer portal), not the ones brought in from job boards and lists
  employerOnly: false,
};

// Everything the page is showing, written as a web address's "?a=1&b=2" part
// for the backend. URLSearchParams takes care of spaces and odd letters.
// Empty filters are left out. Each hidden company is its own "hide=..."
// withRelated adds the fields next to your major (see MoreSuggestions)
// addedSince (a time, or null): only jobs ScoutSearch saved after it ("new since
// your last visit", see NewMatches)
function queryFor({ search, picked, sortBy, filters, forMajor, withRelated, hidden, addedSince }) {
  const query = new URLSearchParams();
  if (addedSince) query.set("added_since", addedSince);
  if (search.trim()) query.set("q", search.trim());
  if (picked !== "All") query.set("type", typeValues[picked]);
  if (sortBy !== "newest") query.set("sort", sortBy);
  if (forMajor) query.set("major", withRelated ? "related" : "only");
  for (const name of ["level", "setting", "posted", "deadline", "include", "exclude", "location"]) {
    if (filters[name].trim()) query.set(name, filters[name].trim());
  }
  // the distance only matters with a city, and 25 is the backend's default too
  if (filters.location.trim() && filters.within !== "25") query.set("within", filters.within);
  if (filters.paidOnly) query.set("paid", "true");
  // the on/off filters (see noFilters above; backend/src/jobs.ts explains each one)
  if (filters.hideExperience) query.set("experience", "hide");
  if (filters.freeOrPaid) query.set("cost", "free-or-paid");
  if (filters.nearMe) query.set("near_me", "1");
  if (filters.myGrade) query.set("grade", "mine");
  if (filters.employerOnly) query.set("source", "employer");
  for (const company of hidden) query.append("hide", company);
  return query.toString();
}

// The same, for a guest (not logged in): the public list, GET /api/jobs in
// backend/src/jobs.ts, which anyone can read. It only knows the search, the
// tab, "Who it's for", "Where", "Paid only", and "Verified employers only" (the
// page hides the other filters for guests), and always lists the newest first.
// Nothing about the guest is sent: there's no login, and these are only the
// filters on screen
function guestQueryFor({ search, picked, filters }) {
  const query = new URLSearchParams();
  if (search.trim()) query.set("q", search.trim());
  if (picked !== "All") query.set("type", typeValues[picked]);
  if (filters.level) query.set("level", filters.level);
  if (filters.setting) query.set("setting", filters.setting);
  if (filters.paidOnly) query.set("paid", "true");
  if (filters.employerOnly) query.set("source", "employer");
  return query.toString();
}

// ---------- Hidden companies ----------
// "Hide jobs from Acme" in a job's pop-up. The list is kept in this browser,
// under your account (so on a shared computer, the next person has their own).
// It isn't saved to your account, and Log out clears it with this browser's
// other copies (forgetAccountCopies in login-status.js). The Cookie Policy says
// so (data/legal.js): change that too if this ever moves to your account.
// try/catch: the browser's storage can be turned off; then it only lasts until
// you leave the page
const hiddenKey = "scoutsearch-hidden-companies";
function loadHidden() {
  try {
    const saved = JSON.parse(localStorage.getItem(accountKey(hiddenKey)));
    return Array.isArray(saved) ? saved.filter((name) => typeof name === "string") : [];
  } catch {
    return [];
  }
}
function saveHidden(list) {
  try {
    localStorage.setItem(accountKey(hiddenKey), JSON.stringify(list));
  } catch {
    // Storage is off: it still works until you leave the page
  }
}

// ---------- Helpers ----------

// Turns a date like "2027-06-28" into words, like "Jun 28".
// "options" says which parts to show, for example { month: "short" } gives "Jun".
// The "T00:00" means midnight, so the date doesn't slip back a day in some time zones.
function formatDate(date, options) {
  return new Date(date + "T00:00").toLocaleDateString("en-US", options);
}

// How long ago a time was, in words: "today", "yesterday", "3 days ago",
// "2 weeks ago", "4 months ago", or "over a year ago". It counts calendar days
// where you are, so a job posted at 11pm last night says "yesterday".
// Math.round handles the days that are 23 or 25 hours long (clocks changing)
function timeAgo(time) {
  const dayOf = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((dayOf(new Date()) - dayOf(new Date(time))) / 86400000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days < 7) return days + " days ago";
  if (days < 30) return Math.floor(days / 7) === 1 ? "1 week ago" : Math.floor(days / 7) + " weeks ago";
  if (days < 365) return Math.floor(days / 30) === 1 ? "1 month ago" : Math.floor(days / 30) + " months ago";
  return "over a year ago";
}

// When an opportunity was posted, for its row and its pop-up:
// { label: "Posted", time } from the company's job site, or, if the site didn't
// say, { label: "Added to ScoutSearch", time } (when we found it), so it never
// claims a job is newer than it is. null if neither is known
function postedOf(opportunity) {
  if (opportunity.postedAt) return { label: "Posted", time: opportunity.postedAt };
  if (opportunity.addedAt) return { label: "Added to ScoutSearch", time: opportunity.addedAt };
  return null;
}

// True when you can't apply anymore: the deadline has gone by, or the company
// took the posting down (status "closed"). A job saved on the tracker, or shared
// in a link, can close after you first saw it. The backend still sends it then
// (so the link doesn't turn into "not found"), and this makes the row and the
// pop-up say "Closed" instead of offering an Apply that leads nowhere.
// Any status other than "open" counts (closed, paused, or one added later), so a
// new status can never show an Apply by mistake. (The backend also sends those jobs
// without their apply link, backend/src/jobs.ts)
function isClosed(opportunity) {
  return opportunity.status !== "open" || isPastDeadline(opportunity.deadline);
}

// True for a job its employer paused (stopped for now). You can't apply (isClosed
// is true too), but it may open again, so instead of "Closed" it says "Paused", and
// its pop-up says "Not accepting applications right now" (decision D4 in
// docs/employer-portal/20-decisions-v2.md). A deadline that has gone by wins:
// then it's over for good, so it says "Closed" like any other
function isPaused(opportunity) {
  return opportunity.status === "paused" && !isPastDeadline(opportunity.deadline);
}

// ---------- Icons ----------
// Small drawings made with SVG. Every one has aria-hidden="true", which hides
// it from screen readers, because the words next to it already say the same
// thing (WCAG).

// The magnifying glass in the search bar.
function SearchIcon() {
  return (
    <svg
      className="discovery-search-icon"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      {/* the glass */}
      <circle cx="11" cy="11" r="7" />
      {/* the handle */}
      <path d="M20 20l-4-4" />
    </svg>
  );
}

// A bookmark, on the Save button. The CSS fills it in once it's saved.
function BookmarkIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 3h12v18l-6-4-6 4z" />
    </svg>
  );
}

// An arrow pointing right, for links and buttons that go somewhere.
function ArrowIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}

// ---------- Pieces of the page ----------

// ---------- Guests ----------
// Anyone can open Opportunities without an account (App.jsx), so a counselor
// can share a link like /discovery?level=high-school. A guest sees the public
// job list (guestQueryFor above), and the page leaves out what needs an
// account or uses up a daily limit: Best fit and the other sorts, "For your
// major", Search the web, Refresh, "Where are you in school?", the number
// boxes (they count your tracker), the filters the public list doesn't know,
// and hiding a company. Save asks them to sign up instead (SignUpNote), and
// Apply just opens the company's site. Nothing new is saved in a guest's
// browser, and nothing about them is sent anywhere.
// Employers and admins (logged in, but not students) see the page the same way,
// read-only (decision D21 in docs/employer-portal/20-decisions-v2.md): isGuest is
// true for them too. They get the public list, and no "Where are you in school?",
// no Save, no "Picked for you", and no sign-up notes (they already have an
// account). They keep the site's top bar (NavBar), and a line under the title
// says they're seeing what students see. See browsingAs in DiscoveryPage

// The top bar for guests: the logo (back to the About page), the sun/moon
// button, Log in, and Sign up. It uses the About page's top bar styles
// ("about-bar" in index.css), so it looks like the bar guests already saw there.
// Logged-in students get NavBar instead
function GuestBar() {
  return (
    <header className="about-bar discovery-guest-bar">
      <div className="about-inner about-bar-row">
        <Link className="about-logo" to="/about">
          <SiteLogo />
        </Link>
        {/* <nav> + aria-label: screen readers can find these links by name (WCAG) */}
        <nav className="about-bar-actions" aria-label="Account">
          <ThemeToggle />
          <Link to="/login" className="about-login-link">
            Log in
          </Link>
          {/* Sign up is the accent blue, so it's the one that stands out */}
          <Link to="/signup" className="about-button">
            Sign up
          </Link>
        </nav>
      </div>
    </header>
  );
}

// What Save says to a guest: saving needs an account, so it says what an
// account gives you, with the two ways to get one as links inside the
// sentence. The row and the pop-up both show it inside their one
// role="status" message, so screen readers read it when it appears (WCAG).
// {" "} keeps the space before a link (JSX drops it at a line break).
// The links are underlined (discovery-inline-link), so inside a sentence they
// don't rely on color alone (WCAG)
function SignUpNote() {
  return (
    <>
      <Link to="/signup" className="discovery-inline-link">
        Sign up free
      </Link>{" "}
      to save jobs, track deadlines, and see which jobs fit you best, or{" "}
      <Link to="/login" className="discovery-inline-link">
        log in
      </Link>
      .
    </>
  );
}

// "via Adzuna": Adzuna's terms ask every site that shows its jobs to link back
// to it, so its name is a link to adzuna.com (in a new tab: the hidden words say
// so, WCAG). Every other source is plain words. props.source is the source's
// name as shown ("Adzuna", see sourceNames near the top of this file)
function SourceName(props) {
  if (props.source !== sourceNames.adzuna) return props.source;
  return (
    <a href="https://www.adzuna.com" target="_blank" rel="noopener noreferrer" className="discovery-inline-link">
      {props.source}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

// The top of the page: the title, one sentence, and the search bar (the
// 2026-11 revamp: a calm title on the page, like a dashboard, instead of the
// old dark navy box).
// props.search is what's typed in the search bar right now, and
// props.setSearch changes it. Discovery (at the bottom) remembers it, so the
// list can use it to filter. props.forHighSchool is true when you're in high
// school (see profileLevel in Discovery): then one more line under the title
// says what's here for you. props.isGuest is true when nobody is logged in:
// then a line says so, with a link to sign up.
// props.browsingAs is "employer" or "admin" when one of them is browsing (isGuest
// is true then too): their line says so instead, with no sign-up link
function DiscoveryHeader(props) {
  // Pressing Enter in a form normally reloads the whole page. This stops
  // that. The list already updates as you type, so Enter doesn't need to do
  // anything else.
  function handleSubmit(event) {
    event.preventDefault();
  }

  return (
    <header className="discovery-head">
      <div className="discovery-head-words">
        {/* The page's one h1 (WCAG) */}
        <h1 className="discovery-head-title">Opportunities</h1>
        <p className="discovery-head-text">
          Real internships, co-ops, research positions, and programs, from company job boards.
        </p>
        {/* Only for high schoolers: ScoutSearch's main idea is helping them get
            experience before college, so the page says so */}
        {props.forHighSchool && (
          <p className="discovery-head-note">
            Summer programs, research, and internships open to high schoolers: experience you can write about on college
            applications.
          </p>
        )}
        {/* Only for guests: what an account adds. It's always there for them
            (it doesn't change), so it isn't a role="status" message */}
        {props.isGuest && !props.browsingAs && (
          <p className="discovery-head-text">
            You're browsing as a guest.{" "}
            <Link to="/signup" className="discovery-inline-link">
              Sign up free
            </Link>{" "}
            to save jobs, track deadlines, and see which jobs fit you best.
          </p>
        )}
        {/* Only for employers and admins: they see the same list students do,
            read-only (no Save, see "Guests" above) */}
        {props.browsingAs && (
          <p className="discovery-head-text">
            You're browsing as {props.browsingAs === "admin" ? "an admin" : "an employer"}. Students see these same listings.
          </p>
        )}
      </div>

      {/* role="search" tells screen readers this is the page's search (WCAG).
          Not until high school or college is picked (props.showSearch): there's
          nothing to search yet */}
      {props.showSearch && (
        <form className="discovery-search" role="search" onSubmit={handleSubmit}>
          <SearchIcon />

          {/* A real label for the typing box. sr-only hides it on screen but
              screen readers still read it. A placeholder is not a label (WCAG). */}
          <label htmlFor="discovery-search-input" className="sr-only">
            Search opportunities
          </label>
          {/* value is what's in the box; onChange runs on every key press and
              saves the new text. event.target.value is the text in the box. */}
          <input
            id="discovery-search-input"
            className="discovery-search-input"
            type="search"
            placeholder="Search by role, company, or city"
            value={props.search}
            onChange={(event) => props.setSearch(event.target.value)}
          />
        </form>
      )}
    </header>
  );
}

// "Where are you in school?" under the title, until we know whether you're in
// high school or college. Nothing else on Opportunities shows or loads before
// that (see levelPicked in DiscoveryPage), so nobody starts on a list of jobs
// they can't get.
//   a student (an account made before the welcome guide asked, or that skipped
//     it): each button saves the answer to your profile, so Best fit uses it too.
//     The box only shows once the server has sent your profile (state "ready"):
//     before that we don't know yet, and with no server the answer couldn't be
//     saved. Meanwhile the line under it says "Loading..." (or that the server
//     can't be reached)
//   a guest: the buttons only pick which list to show. Nothing is saved
//     anywhere (DiscoveryPage puts it in the address, see pickGuestLevel)
// props.profile is useMyProfile() from Discovery, props.isGuest says which of
// the two, props.picked is true once it's known, and props.onGuestPick(level)
// is what a guest's button does
function LevelPrompt(props) {
  const profile = props.profile;
  // true while saving, so the buttons can't be pressed twice
  const [saving, setSaving] = useState(false);
  // What happened, read out by screen readers (role="status" below)
  const [message, setMessage] = useState("");
  // The message, so the keyboard focus can go there once the buttons are gone
  const messageRef = useRef(null);
  const needsLevel = props.isGuest ? !props.picked : profile.state === "ready" && !profile.data.level;
  // A student whose profile hasn't arrived yet: what the line under the title says meanwhile
  let waitText = "";
  if (!props.isGuest && !props.picked && !needsLevel) {
    waitText = profile.state === "offline"
      ? "Couldn't reach the server to see whether you're in high school or college. Check your internet, then reload the page."
      : "Loading...";
  }

  async function pick(level) {
    // Already saving: ignore a second click (see aria-disabled on the buttons)
    if (saving) return;
    // A guest: nothing to save, the page just shows that list. The buttons are
    // gone then, so the focus goes to the message (WCAG)
    if (props.isGuest) {
      props.onGuestPick(level);
      setMessage(level === "high-school" ? "Showing opportunities for high schoolers." : "Showing opportunities for college students.");
      messageRef.current?.focus();
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      // Saving replaces the whole profile, so it starts from the newest copy
      // (latestProfile), with only the level changed. account: whose, read before
      // waiting, so the save can only go to the account the copy came from
      const account = loggedInId();
      const latest = await latestProfile(account);
      if (!latest) throw new Error("Couldn't reach the server. Try again in a minute.");
      await saveProfile({ ...latest, level: level }, false, account);
      setMessage(
        (level === "high-school" ? "Saved: you're in high school." : "Saved: you're in college.") +
          " You can change it any time on My info.",
      );
      // The button you pressed is gone now, so the focus goes to the message
      // instead of dropping to the top of the page (WCAG)
      messageRef.current?.focus();
    } catch (error) {
      // The buttons stay, so you can try again
      setMessage("Couldn't save it: " + error.message);
    }
    setSaving(false);
  }

  return (
    <>
      {needsLevel && (
        <section className="discovery-level" aria-labelledby="discovery-level-title">
          <div className="discovery-level-words">
            <h2 id="discovery-level-title" className="discovery-level-title">
              Where are you in school?
            </h2>
            <p className="discovery-level-text">
              {props.isGuest
                ? "Pick one to see the opportunities you can apply to."
                : "Pick one to see the opportunities you can apply to. It's saved to My info, so Best fit uses it too."}
            </p>
          </div>
          {/* aria-disabled (not "disabled") while saving: "disabled" would drop
              the keyboard focus from the button you just pressed. pick() ignores
              clicks meanwhile, like Sign up's button (Signup.jsx) */}
          <div className="discovery-level-buttons">
            <button type="button" className="discovery-outline-button" onClick={() => pick("high-school")} aria-disabled={saving}>
              I'm in high school
            </button>
            <button type="button" className="discovery-outline-button" onClick={() => pick("college")} aria-disabled={saving}>
              I'm in college
            </button>
          </div>
        </section>
      )}
      {/* Always on the page, so screen readers hear it when it changes (WCAG).
          tabIndex -1 lets the code above focus it, without making it a Tab stop */}
      <p className="discovery-level-message" role="status" tabIndex={-1} ref={messageRef}>
        {message || waitText}
      </p>
    </>
  );
}

// The green loading bar: a gray pill that fills up with green, while jobs are
// on their way (index.css, "The green loading bars"). It can't know how far
// along the server really is, so it shows no number: it fills fast at first,
// then slower, and stops at about 90% until the jobs arrive.
// props.className says where it is (in a summary box, or under "Loading
// opportunities..."). It's only a picture, so screen readers skip it
// (aria-hidden): the words next to it say it's loading (WCAG)
function LoadingBar(props) {
  return (
    <span className={"discovery-progress " + props.className} aria-hidden="true">
      <span className="discovery-progress-fill" />
    </span>
  );
}

// What a summary box shows where its number will go, while it's on its way:
// the green loading bar, and the word "Loading" for screen readers (WCAG)
function NumberLoading() {
  return (
    <>
      <LoadingBar className="discovery-summary-progress" />
      <span className="sr-only">Loading</span>
    </>
  );
}

// A dash where a summary box's number would go, when it couldn't be loaded, so
// it doesn't look like it's still loading, or like a real 0. Screen readers
// hear "Couldn't load" instead of "dash" (WCAG)
function NumberMissing() {
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="sr-only">Couldn't load</span>
    </>
  );
}

// ---------- New since your last visit (plan item #23) ----------

// When your last visit was, in words: "earlier today", "yesterday", or "on Nov 22"
function sinceWords(since) {
  const then = new Date(since);
  const day = (date) => date.toLocaleDateString("en-CA"); // the day, like "2026-11-22"
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (day(then) === day(today)) return "earlier today";
  if (day(then) === day(yesterday)) return "yesterday";
  // the year too, if it isn't this year ("on Dec 28, 2025"), so an old visit doesn't read as recent
  const sameYear = then.getFullYear() === today.getFullYear();
  return "on " + then.toLocaleDateString("en-US", sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

// "3 new matches since your last visit on Nov 22." at the top of Opportunities,
// with "Show only these", which switches the list to just those jobs and back
// (it's an on/off button, like "For your major": aria-pressed says which).
// A "match" is a job that fits the filters you have on right now (your level,
// your major, ...), that ScoutSearch saved after your last visit, whenever the
// company posted it.
// props.count is how many (null until the answer arrives, or if it couldn't be
// asked), props.since is when your last visit was (see data/last-visit.js), and
// props.onlyNew / props.setOnlyNew are the button's on/off.
// Nothing shows on a first visit (no since), or while there's nothing new to
// show, with two exceptions, so the button never disappears from under you:
//   - "Show only these" is on: the box stays, so it can be turned off again
//   - props.keepShowing: the button has been pressed on this page. Otherwise
//     turning it off with nothing new would take the button away while the
//     keyboard focus is on it, dropping the focus to the top of the page (WCAG)
function NewMatches(props) {
  if (!props.since) return null;
  const nothingToShow = props.count === null || props.count === 0;
  if (nothingToShow && !props.onlyNew && !props.keepShowing) return null;
  const word = props.count === 1 ? "match" : "matches";
  // When your last visit was, in words ("earlier today", "on Nov 22")
  const when = sinceWords(props.since);
  return (
    // aria-label names the box for screen readers (WCAG)
    <section className="discovery-new" aria-label="New since your last visit">
      <p className="discovery-new-words">
        {props.count === null ? (
          // the count couldn't be asked (no internet): say what the list is showing
          (props.onlyNew ? "Showing only the jobs that are new since your last visit " : "Couldn't count the new matches since your last visit ") + when + "."
        ) : props.count === 0 ? (
          "No new matches with these filters since your last visit " + when + "."
        ) : (
          <>
            <strong className="discovery-new-number">{props.count.toLocaleString()}</strong> new {word} since your last
            visit {when}.
          </>
        )}
      </p>
      <button type="button" className="discovery-chip" aria-pressed={props.onlyNew} onClick={() => props.setOnlyNew(!props.onlyNew)}>
        {/* The check mark only shows while it's on; aria-pressed says the same */}
        {props.onlyNew && <span aria-hidden="true">✓ </span>}
        Show only these
      </button>
    </section>
  );
}

// ---------- "Picked for you" (step 5) ----------
// 3 opportunities that fit you best, as cards near the top of the page, and
// "Show different ones" for the next 3. The backend picks them from your
// profile (GET /api/jobs/picked, backend/src/picks.ts): never one on your
// tracker, from a company you've hidden, found by the web search, or asking
// for years of experience. They don't follow the filters on the page (they're
// picked for you, not for the search), so changing a filter doesn't reload them.

// The address for one set of picks: round 0 is the first 3, round 1 the next 3,
// and so on. Each hidden company is its own "hide=...", like the list's
function picksPath(round, hidden) {
  const query = new URLSearchParams();
  query.set("round", String(round));
  for (const company of hidden) query.append("hide", company);
  return "/jobs/picked?" + query.toString();
}

// The backend's answer, in the page's shape: { jobs (each like the list's, see
// toOpportunity), round (the set it sent), rounds (how many sets there are),
// ignored ("level": you haven't said high school or college yet; "profile": a
// college student with no major and fewer than 2 skills; or null), level }.
// Anything that isn't a list of jobs didn't come from our backend
function readPicks(body) {
  if (!Array.isArray(body.jobs)) throw new Error("Couldn't reach the server. Try again in a minute.");
  return {
    jobs: body.jobs.map(toOpportunity),
    round: Number.isInteger(body.round) ? body.round : 0,
    rounds: Number.isInteger(body.rounds) ? body.rounds : 0,
    ignored: body.ignored === "level" || body.ignored === "profile" ? body.ignored : null,
    level: body.level === "high-school" ? "high-school" : "college",
  };
}

// The line under "Picked for you": how they were picked, from what your profile
// says, with a link to My info when adding something would give better picks.
// props.count is how many cards there are (3, or fewer near the end of the
// list), props.highSchool is true for a high schooler, props.hasMajor is true
// when your profile has a major, and props.skillCount is how many skills it has.
// The words for one card are a little different ("It doesn't ask" instead of
// "None ask"). The links are underlined (discovery-inline-link), so inside a
// sentence they don't rely on color alone (WCAG). {" "} keeps the space before them
function PicksIntro(props) {
  const one = props.count === 1;
  const what = one ? "1 opportunity" : props.count + " opportunities";
  const noneAsk = one ? "It doesn't ask for experience." : "None ask for experience.";
  const thatDont = one ? "that doesn't ask for experience" : "that don't ask for experience";
  // "Add skills on My info for better picks." (a link to My info's Skills box)
  const addSkills = (
    <>
      <Link to="/my-info#skills" className="discovery-inline-link">
        Add skills on My info for better picks
      </Link>
      .
    </>
  );
  if (props.highSchool) {
    return props.skillCount > 0 ? (
      what + " open to high school students, picked from your skills and where you live. " + noneAsk
    ) : (
      <>
        {what} open to high school students {thatDont}. {addSkills}
      </>
    );
  }
  if (props.hasMajor) {
    return props.skillCount > 0 ? (
      what + " for college students in your major, picked from your skills and where you live. " + noneAsk
    ) : (
      <>
        {what} for college students in your major {thatDont}. {addSkills}
      </>
    );
  }
  // No major, but at least 2 skills (with fewer, the backend says "profile" instead)
  return (
    <>
      {what} for college students that {one ? "names" : "name"} at least 2 of your skills. {noneAsk}{" "}
      <Link to="/my-info#basics" className="discovery-inline-link">
        Add your major on My info for better picks
      </Link>
      .
    </>
  );
}

// "Picked for you": the heading, the line under it (PicksIntro), the cards
// (OpportunityCard), and "Show different ones" with its message.
// What's passed in:
//   isGuest      true when nobody is logged in. Guests never get picks (they're
//                picked from a profile): on the high school list (props.forGuests,
//                a counselor's ?level=high-school link) they see the heading and
//                a link to sign up instead, and nothing anywhere else
//   level        the level on your profile ("high-school", "college", or ""): when
//                you pick one ("Where are you in school?"), the picks load again
//   hasMajor, skillCount   for the words under the heading (see PicksIntro)
//   hidden       the companies you've hidden, and onHide hides one more
//                ("Hide jobs from ..." in a card's pop-up)
//   tries        goes up after Refresh or "Try again", which load the picks again too
function PickedForYou(props) {
  const isGuest = props.isGuest === true;
  // The backend's answer (see readPicks), or null until the first one arrives
  const [answer, setAnswer] = useState(null);
  // true while "Show different ones" is loading: the button is aria-disabled then
  const [loading, setLoading] = useState(false);
  // What the status line under the cards says (read out by screen readers). Only
  // "Show different ones" changes it: the picks loading again by themselves
  // (after hiding a company, or Refresh) aren't read out, since you didn't ask
  const [message, setMessage] = useState("");
  // true once there's been more than one set of picks. The button then stays,
  // even if a later answer has only one set, so it never disappears while the
  // keyboard focus is on it (WCAG)
  const [showButton, setShowButton] = useState(false);
  // Counts the requests for picks (a reload, or a button press). Only the newest
  // one's answer is used, so a late answer can't replace a newer one (like
  // listRequest in DiscoveryPage). A ref, because changing it doesn't need a redraw
  const request = useRef(0);
  // The set on screen now, so loading again (after hiding a company) asks for the same one
  const round = useRef(0);
  // The "Picked for you" heading: the keyboard focus goes there after hiding a company
  const headingRef = useRef(null);
  // The hidden companies as text, so the picks only load again when the list
  // really changes (see the useEffect below)
  const hiddenText = JSON.stringify(props.hidden);
  // The shelf itself, to check whether one of its pop-ups is open (see below)
  const shelfRef = useRef(null);

  // Loads the picks when the page opens, and again when your level or your
  // hidden companies change, or after Refresh. It waits 0.3 seconds like the
  // list, so hiding two companies quickly is one request
  useEffect(() => {
    if (isGuest) return;
    // true once this is out of date (see the cleanup at the bottom)
    let ignore = false;
    // The shelf has no "Try again" button (it just doesn't show when loading
    // fails), so a load that fails because the server is busy or still waking up
    // (our free server sleeps when nobody's used it for a while) tries again by
    // itself: 5 seconds later, then 15 (canRetry in api.js says which failures)
    const waits = [300, 5000, 15000];
    let timer;
    function load(attempt) {
      timer = setTimeout(() => send(attempt), waits[attempt]);
    }
    function send(attempt) {
      const thisRequest = ++request.current;
      api(picksPath(round.current, JSON.parse(hiddenText)))
        .then((body) => {
          if (ignore || request.current !== thisRequest) return;
          // A card's pop-up is open (say, Refresh finished while you were saving a
          // job): keep these cards, or the pop-up would vanish from under you and
          // take the keyboard focus with it (WCAG). The next reload catches up
          if (shelfRef.current?.querySelector("dialog[open]")) return;
          const next = readPicks(body);
          round.current = next.round;
          setAnswer(next);
          if (next.rounds > 1) setShowButton(true);
          // If this replaced a "Show different ones" that was still loading,
          // that one is over: the button works again, and nothing is read out
          setLoading(false);
          setMessage("");
        })
        .catch((error) => {
          // The real reason goes to the console (F12). If no picks have loaded
          // yet, the shelf just doesn't show (see below); if some have, they stay
          console.error("Loading picks failed:", error);
          if (ignore || request.current !== thisRequest) return;
          // busy or waking up: try again a little later (see waits above)
          if (canRetry(error) && attempt + 1 < waits.length) {
            load(attempt + 1);
            return;
          }
          setLoading(false);
          setMessage("");
        });
    }
    load(0);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [isGuest, props.level, hiddenText, props.tries]);

  // "Show different ones": asks for the next set. The button stays on the page
  // the whole time (aria-disabled, not disabled, which would drop the keyboard
  // focus), and the status line says what's happening (WCAG)
  async function showDifferent() {
    // Already loading: ignore the press (see aria-disabled on the button)
    if (loading) return;
    const wanted = answer.round + 1;
    const thisRequest = ++request.current;
    setLoading(true);
    setMessage("Loading different picks…");
    try {
      const next = readPicks(await api(picksPath(wanted, props.hidden)));
      // A newer request took over (it sets loading and the message itself)
      if (request.current !== thisRequest) return;
      round.current = next.round;
      setAnswer(next);
      if (next.rounds > 1) setShowButton(true);
      // After the last set, the backend starts over at the first: then the set
      // it sent isn't the one asked for
      const count = next.jobs.length;
      setMessage(
        next.round !== wanted
          ? "That's all of them. Showing the first picks again."
          : "Showing " + count + " different " + (count === 1 ? "pick" : "picks") + ".",
      );
    } catch (error) {
      // The cards on screen stay, and the line says what happened
      console.error("Loading different picks failed:", error);
      if (request.current !== thisRequest) return;
      setMessage("Couldn't load different picks. Check your connection, then try again.");
    }
    setLoading(false);
  }

  // "Hide jobs from ..." in a card's pop-up: the page hides the company (its
  // cards go away right away, see shown below, and the picks load again without
  // it). The card you were on is gone, so the keyboard focus goes to the heading
  // instead of dropping to the top of the page (WCAG)
  function hideFromPicks(company) {
    props.onHide(company);
    headingRef.current?.focus();
  }

  // Guests: only on the high school list, with a way to get picks
  if (isGuest) {
    if (!props.forGuests) return null;
    return (
      <section className="discovery-picked" aria-labelledby="discovery-picked-title">
        <h2 id="discovery-picked-title" className="discovery-picked-title">
          Picked for you
        </h2>
        <p className="discovery-picked-intro">
          <Link to="/signup" className="discovery-text-link">
            Sign up to get 3 picks
            <ArrowIcon />
          </Link>
        </p>
      </section>
    );
  }

  // Nothing yet (or the first load failed), or you haven't said high school or
  // college yet: no shelf ("Where are you in school?" above asks first)
  if (answer === null || answer.ignored === "level") return null;

  // The picks, minus companies you've just hidden (the new picks are on their way)
  const hiddenNames = props.hidden.map((name) => name.toLowerCase());
  const shown = answer.jobs.filter((job) => !hiddenNames.includes(String(job.organization).toLowerCase()));

  return (
    // aria-labelledby names the shelf with its heading (WCAG)
    <section className="discovery-picked" aria-labelledby="discovery-picked-title" ref={shelfRef}>
      <div className="discovery-picked-head">
        {/* tabIndex -1 lets hideFromPicks move the focus here, without making
            it a stop when you press Tab (WCAG) */}
        <h2 id="discovery-picked-title" className="discovery-picked-title" tabIndex={-1} ref={headingRef}>
          Picked for you
        </h2>
        <p className="discovery-picked-intro">
          {answer.ignored === "profile" ? (
            // Not enough on the profile to pick from: what to add, as a link
            <>
              <Link to="/my-info#basics" className="discovery-inline-link">
                Add your major, or at least 2 skills, on My info to get 3 picks
              </Link>
              .
            </>
          ) : answer.jobs.length === 0 ? (
            "No picks right now. New listings come in every day, so check back soon."
          ) : (
            <PicksIntro
              count={answer.jobs.length}
              highSchool={answer.level === "high-school"}
              hasMajor={props.hasMajor}
              skillCount={props.skillCount}
            />
          )}
        </p>
      </div>

      {/* The cards. Each one's pop-up title id starts with its own prefix (see OpportunityCard) */}
      {shown.length > 0 && (
        // role="list": Safari's screen reader stops calling a list a list once
        // its bullets are hidden (list-style: none), so this says it again (WCAG)
        <ul className="discovery-card-list" role="list">
          {shown.map((opportunity) => (
            <OpportunityCard
              key={opportunity.id}
              opportunity={opportunity}
              onHide={hideFromPicks}
              idPrefix="discovery-picked-dialog-title-"
            />
          ))}
        </ul>
      )}

      {/* "Show different ones" (only when there's more than one set), and the
          status line. The line is always on the page, even when it's empty,
          because screen readers only read a role="status" out when its words
          CHANGE (WCAG) */}
      <div className="discovery-picked-more">
        {showButton && (
          <button type="button" className="discovery-outline-button" aria-disabled={loading} onClick={showDifferent}>
            Show different ones
          </button>
        )}
        <p className="discovery-picked-message" role="status">
          {message}
        </p>
      </div>
    </section>
  );
}

// The three summary boxes under the title: how many opportunities match your
// filters, how many are due soon, and how many are on your tracker. Like the
// number boxes at the top of a dashboard, so you see the big picture first.
// props.total is how many match (null if they couldn't be loaded), props.dueSoon
// is { count, first } for the jobs matching your filters that are due in the
// next 14 days (null until it arrives, and count is null if it couldn't be
// loaded), props.trackerCount is how many are on your tracker, and props.loading
// is true while the jobs are still on their way (the numbers show a gray
// loading bar until then, not a wrong 0; a dash if they can't be loaded).
function SummaryBoxes(props) {
  // The first one due, for the note under the number ("First up: ...")
  const first = props.dueSoon?.first;
  // true if the due-soon jobs couldn't be loaded
  const dueSoonFailed = props.dueSoon !== null && props.dueSoon.count === null;

  return (
    // A list, so screen readers say "list, 3 items" (WCAG)
    <ul className="discovery-summary" aria-label="Summary">
      <li className="discovery-summary-box">
        <span className="discovery-summary-label">Match your filters</span>
        <span className="discovery-summary-number">
          {props.loading ? <NumberLoading /> : props.total === null ? <NumberMissing /> : props.total.toLocaleString()}
        </span>
        <span className="discovery-summary-note">Internships, co-ops, research, and programs</span>
      </li>
      <li className="discovery-summary-box">
        <span className="discovery-summary-label">Due in the next 2 weeks</span>
        <span className="discovery-summary-number">
          {props.dueSoon === null ? <NumberLoading /> : dueSoonFailed ? <NumberMissing /> : props.dueSoon.count}
        </span>
        <span className="discovery-summary-note">
          {/* "first ? (...) : (...)" means "if there's one due, name it; if not, say so" */}
          {dueSoonFailed
            ? "Couldn't load this right now"
            : first
              ? "First up: " + first.title + ", " + formatDate(first.deadline, { month: "short", day: "numeric" })
              : "Nothing due soon"}
        </span>
      </li>
      <li className="discovery-summary-box">
        <span className="discovery-summary-label">On your tracker</span>
        <span className="discovery-summary-number">{props.trackerCount}</span>
        {/* A real link, so the whole idea "go see them" is one click away */}
        <Link to="/applications" className="discovery-summary-link">
          Open My applications
          <ArrowIcon />
        </Link>
      </li>
    </ul>
  );
}

// The row of tabs (All, Internship, Co-op, ...), drawn as one gray strip
// with the picked tab as a white pill (the revamp's "segmented" look).
// props.picked is the tab that's on right now, and props.setPicked changes it.
// (The tabs used to show a count each. The backend filters now, so the number
// for the picked tab is in the first summary box instead.)
// (Before the revamp, a blue line slid under the picked tab. The white pill
// shows the same thing without needing to measure the page.)
function TypeTabs(props) {
  return (
    // role="group" + aria-label tells screen readers these buttons belong
    // together and what they're for (WCAG)
    <div className="discovery-tabs" role="group" aria-label="Show opportunity type">
      {/* One button per tab. .map() goes through the tabs list in order. */}
      {tabs.map((tab) => (
        <button
          key={tab}
          type="button"
          // The picked tab also gets "discovery-tab-picked", which makes it the white pill
          className={tab === props.picked ? "discovery-tab discovery-tab-picked" : "discovery-tab"}
          // aria-pressed tells screen readers which tab is on (WCAG)
          aria-pressed={tab === props.picked}
          onClick={() => props.setPicked(tab)}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}

// "By kind" and "One list", next to the tabs (high schoolers, and guests on the
// high school list, on the All tab): the cards grouped by kind (KindGroups),
// or the one table everyone else gets. Drawn like the tabs, as two on/off
// buttons: aria-pressed tells screen readers which one is on (WCAG).
// props.oneList is true while "One list" is on, and props.setOneList changes it
function ViewSwitch(props) {
  return (
    // role="group" + aria-label: screen readers hear what the two buttons are for (WCAG)
    <div className="discovery-tabs discovery-view-switch" role="group" aria-label="How to show opportunities">
      <button
        type="button"
        className={props.oneList ? "discovery-tab" : "discovery-tab discovery-tab-picked"}
        aria-pressed={!props.oneList}
        onClick={() => props.setOneList(false)}
      >
        By kind
      </button>
      <button
        type="button"
        className={props.oneList ? "discovery-tab discovery-tab-picked" : "discovery-tab"}
        aria-pressed={props.oneList}
        onClick={() => props.setOneList(true)}
      >
        One list
      </button>
    </div>
  );
}

// An X, for the pop-up's close button.
function CloseIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12M18 6L6 18" />
    </svg>
  );
}

// ---------- "Can I apply?" ----------
// The checklist in the pop-up (plan item #21). The backend marks each thing the
// job asks for against your profile and resume (checklistFor in
// backend/src/fit.ts), and this shows it. Each item is
// { kind, text, status, note }:
//   kind    "level" (who it's for), "line" (a line from the post), or "skill"
//   status  one of the four marks below
//   note    a short extra line, like "Not on your profile or resume yet: SQL"

// The words for each mark
const checkWords = { have: "You have this", missing: "Not yet", no: "Not for you", check: "Check yourself" };

// The little picture for each mark: a check, an empty circle (not yet), an X,
// or a question mark. The mark is written in words next to it, so screen
// readers skip the picture (WCAG)
function MarkIcon(props) {
  const drawings = {
    have: <path d="M5 12.5l4.5 4.5L19 7.5" />,
    missing: <circle cx="12" cy="12" r="7.5" />,
    no: <path d="M7 7l10 10M17 7L7 17" />,
    check: (
      <>
        <circle cx="12" cy="12" r="8.5" />
        <path d="M9.7 9.6a2.4 2.4 0 1 1 3.3 2.2c-.6.3-1 .8-1 1.4v.4" />
        <path d="M12 16.8h.01" />
      </>
    ),
  };
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {drawings[props.status] ?? drawings.check}
    </svg>
  );
}

// The verdict over the checklist: how many of the things that could be checked
// you have. "Check yourself" ones don't count either way (they can't be told
// from your profile), so they're mentioned after it instead.
// Gives back { words, more }, like { words: "Within reach: you have 3 of 5.",
// more: "2 more to check yourself." }
function verdictFor(items) {
  // Who it's for decides first:
  // - a high school job, for a college student ("Not for you")
  const level = items.find((item) => item.kind === "level");
  if (level?.status === "no") return { words: "Probably not for you: it's for high school students.", more: "" };
  // - a program for younger grades, for a high schooler (a "grade" line marked "Not for you")
  if (items.some((item) => item.kind === "grade" && item.status === "no")) return { words: "Probably not for you: it's for younger students.", more: "" };
  // - a college job, for a high schooler ("Not yet"): for later, whatever the
  //   rest says, so the rest is counted on its own
  const forLater = level?.status === "missing";
  const rest = forLater ? items.filter((item) => item !== level) : items;

  // how many of the items have this mark
  const count = (status) => rest.filter((item) => item.status === status).length;
  const have = count("have");
  const missing = count("missing");
  const toCheck = count("check");
  const checked = have + missing;
  const more = toCheck === 0 ? "" : toCheck === 1 ? "1 more to check yourself." : toCheck + " more to check yourself.";

  if (forLater) {
    return {
      words: checked === 0 ? "For later: it's for college students." : "For later: it's for college students, but you have " + have + " of " + checked + " of the rest.",
      more,
    };
  }
  if (checked === 0) return { words: "These couldn't be checked against your profile, so read them and decide.", more: "" };
  if (missing === 0) {
    return { words: checked === 1 ? "You have the one thing that could be checked." : "You have all " + checked + " things that could be checked.", more };
  }
  // at least half: worth a try. Fewer: still worth applying (many students do)
  if (have >= missing) return { words: "Within reach: you have " + have + " of " + checked + ".", more };
  return { words: "A stretch: you have " + have + " of " + checked + ". You can still apply.", more };
}

// True if an item can go on the prep list: a "Not yet" skill or line of the
// post (plan item #22). Not "who it's for", your grade, your age, or a cost:
// those aren't things to prepare, so they have no button
function canPrep(item) {
  return item.status === "missing" && (item.kind === "skill" || item.kind === "line");
}

// "Add to my prep list" under one item. props.onList is true once it's on the
// prep list: then it says "On your prep list" with a check, and pressing it
// does nothing (aria-disabled). It stays the same button either way, so the
// keyboard focus stays on it when it changes (WCAG).
// Its name is the words on it, and aria-describedby adds the item's words
// (props.describedBy is their id), so screen readers hear "Add to my prep
// list, button, Tableau": the buttons don't all sound the same, and a long
// requirement (some are whole paragraphs) doesn't become the button's name (WCAG)
function PrepButton(props) {
  return (
    <button
      type="button"
      className="discovery-prep-button"
      aria-disabled={props.onList ? "true" : undefined}
      aria-describedby={props.describedBy}
      onClick={() => {
        if (!props.onList) props.onAdd(props.step);
      }}
    >
      {props.onList ? (
        <>
          <MarkIcon status="have" />
          On your prep list
        </>
      ) : (
        "Add to my prep list"
      )}
    </button>
  );
}

// One list of marked items (see ApplyChecklist below). props.onAdd is what
// "Add to my prep list" runs, and props.trackerNotes the job's notes on the
// tracker (to tell which items are on the prep list already). Without onAdd
// (it's always there for logged-in students), there are no buttons.
// Real posts sometimes say the same thing twice, so the key adds the item's
// place in the list (index) to its words, to keep every key different
function CheckList(props) {
  // A start for this list's ids that no other list on the page has (each pop-up
  // has its own lists), so each item's words can have an id for its prep button
  const idStart = useId();
  return (
    <ul className="discovery-check-list">
      {props.items.map((item, index) => (
        // the mark's class picks its colors (index.css, "Can I apply?")
        <li key={index + item.text} className={"discovery-check-item discovery-check-" + item.status}>
          <span className="discovery-check-icon">
            <MarkIcon status={item.status} />
          </span>
          <span>
            <span className="discovery-check-text" id={idStart + "-" + index}>
              {item.text}
            </span>
            {item.note && <span className="discovery-check-note">{item.note}</span>}
            {props.onAdd && canPrep(item) && (
              <PrepButton
                step={item.text}
                onList={isOnPrepList(props.trackerNotes, item.text)}
                onAdd={props.onAdd}
                describedBy={idStart + "-" + index}
              />
            )}
          </span>
          <span className="discovery-check-status">{checkWords[item.status]}</span>
        </li>
      ))}
    </ul>
  );
}

// "Can I apply?": the verdict, then who it's for and the post's own lines,
// then the skills the post names, then where the marks come from.
// props.items is the job's checklist (see above). props.onAddToPrep and
// props.trackerNotes are for "Add to my prep list" (see PrepButton above)
function ApplyChecklist(props) {
  const items = props.items;
  // The last "Add to my prep list": { step, result } ("added" or "full", see
  // addToPrepList in data/tracker.js), or null before the first one
  const [lastPrep, setLastPrep] = useState(null);

  // "Add to my prep list": adds the step, and remembers what happened, for the line below
  function addStep(step) {
    const { result } = props.onAddToPrep(step);
    if (result === "added" || result === "full") setLastPrep({ step: step, result: result });
  }

  // The words of the line under the lists, worked out from the tracker as it is
  // NOW (not when the button was pressed), so they're never out of date: once
  // the job is taken off the tracker (Saved pressed again) or moved, the line
  // changes with it. "" when there's nothing to say
  const columnNames = { saved: "Saved", preparing: "Preparing", submitted: "Submitted" };
  // the step in quotes, on one line, and cut short if it's a long requirement
  const quoted = (step) => {
    const words = step.replace(/\s+/g, " ").trim();
    return "“" + (words.length > 80 ? words.slice(0, 80) + "…" : words) + "”";
  };
  let prepWords = "";
  if (lastPrep?.result === "added" && isOnPrepList(props.trackerNotes, lastPrep.step) && columnNames[props.trackerStage]) {
    prepWords = "Added " + quoted(lastPrep.step) + " to your prep list. The job is in " + columnNames[props.trackerStage] + " on My applications.";
  } else if (lastPrep?.result === "full" && !isOnPrepList(props.trackerNotes, lastPrep.step)) {
    prepWords = "Couldn't add " + quoted(lastPrep.step) + ": this job's notes are full (5,000 letters). Make room in its notes on My applications.";
  }
  // the skills get their own list, under "Skills the post names"
  const main = items.filter((item) => item.kind !== "skill");
  const skills = items.filter((item) => item.kind === "skill");
  // Only "who it's for" (the post lists no skills or requirements): a verdict
  // like "You have the one thing" would promise too much, so there's none
  const onlyLevel = skills.length === 0 && main.every((item) => item.kind === "level");
  const verdict = verdictFor(items);

  return (
    <>
      <h3 className="discovery-dialog-heading">Can I apply?</h3>
      {!onlyLevel && (
        <p className="discovery-check-verdict">
          {verdict.words}
          {verdict.more && <span className="discovery-check-verdict-more"> {verdict.more}</span>}
        </p>
      )}
      <CheckList items={main} onAdd={props.onAddToPrep && addStep} trackerNotes={props.trackerNotes} />
      {skills.length > 0 && (
        <>
          <h4 className="discovery-check-label">Skills the post names</h4>
          <CheckList items={skills} onAdd={props.onAddToPrep && addStep} trackerNotes={props.trackerNotes} />
        </>
      )}
      {/* What happened after "Add to my prep list", with a link to the tracker.
          role="status" reads it out when it appears; it's always on the page
          (empty at first), so screen readers notice the words arriving (WCAG) */}
      <p className="discovery-prep-message" role="status">
        {prepWords && (
          <>
            {prepWords}{" "}
            <Link to="/applications" className="discovery-text-link">
              Open My applications
              <ArrowIcon />
            </Link>
          </>
        )}
      </p>
      <p className="discovery-check-footnote">
        {onlyLevel
          ? "The post doesn't list skills or requirements that can be checked, so read it to be sure. "
          : "Checked against your profile and resume, so read the post too. "}
        Have something marked Not yet?{" "}
        <Link to="/my-info#skills" className="discovery-text-link">
          Add it on My info
          <ArrowIcon />
        </Link>
      </p>
    </>
  );
}

// The pop-up with everything about one opportunity. It opens when you press
// "View" or the job's title.
//
// It's a <dialog>, the browser's own pop-up. Opened with showModal(), the
// browser does the hard parts for us (WCAG):
//   - the page behind it is dimmed and can't be clicked or tabbed to
//   - the Escape key closes it
//   - when it closes, the keyboard goes back to the button that opened it
//
// What's passed in:
//   opportunity        the opportunity to show
//   ref                a reference to the <dialog>, so the row (or card) can open it.
//                      (In React 19, "ref" can be passed in like any other prop.)
//   saved, toggleSave  the same Save on/off as the row's (or card's) button, and
//                      the function that flips it (and updates the tracker)
//   applyStep          "none", "asked" once Apply was pressed (the pop-up asks
//                      if you sent your application), "applied" once you said
//                      Yes, or "later" once you said Not yet
//   onApply            what Apply runs (it only asks, see askIfApplied in useJobActions)
//   onConfirmApplied   what "Yes, I sent it" runs (it moves the job to
//                      Submitted on the tracker)
//   onNotYet           what "Not yet" runs (it keeps the job in Saved on the
//                      tracker, so it isn't lost)
//   isGuest            true when nobody is logged in (see "Guests" above): no
//                      "Hide jobs from ...", and Save isn't an on/off
//   askedToSignUp      true once a guest pressed Save: the note says to sign up
//   readOnly           true for an employer or admin browsing (see "Guests" above):
//                      no Save button at all (they have nothing to save to, and
//                      don't need the sign-up note)
//   trackerNotes       this job's notes on the tracker ("" if it isn't on it)
//   trackerStage       its column on the tracker ("saved", "preparing",
//                      "submitted"), or null if it isn't on it
//   onAddToPrep        what "Add to my prep list" runs, with the step (see
//                      addStepToPrepList in useJobActions); undefined for guests
//
// { opportunity, ref, saved, ... } below "unpacks" the props: it's a
// shorter way of writing props.opportunity, props.ref, and so on. It's
// needed here because React's rules check that a ref is never read while
// the page is being drawn, and keeping it separate from the other props
// makes that clear.
// Give employer postings a clear source on the cards and in the dialog.
function OpportunitySource({ opportunity }) {
  if (opportunity.employerPosted) {
    return <>Posted by {opportunity.organization}{opportunity.verifiedEmployer && " · Verified employer"}</>;
  }
  return <>{opportunity.organization} · via <SourceName source={opportunity.source} /></>;
}

function ListingReport({ jobId, account }) {
  const id = useId();
  const summary = useRef(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");

  async function send(event) {
    event.preventDefault();
    if (sending) return;
    const fields = new FormData(event.currentTarget);
    setSending(true);
    setError("");
    try {
      await reportListing(jobId, fields.get("reason"), fields.get("details"), account);
      // Keep keyboard focus somewhere visible after replacing the form.
      summary.current?.focus();
      setSent(true);
    } catch (failure) {
      setError(failure.message);
    } finally {
      setSending(false);
    }
  }

  return (
    <details className="discovery-report">
      <summary ref={summary}>Report listing</summary>
      {sent ? (
        <p className="discovery-dialog-text" role="status">Report sent to ScoutSearch for review.</p>
      ) : (
        <form className="discovery-report-form" onSubmit={send}>
          <label htmlFor={id + "-reason"}>Reason</label>
          <select id={id + "-reason"} name="reason" required defaultValue="">
            <option value="">Choose a reason</option>
            {reportReasons.map(([value, words]) => <option key={value} value={value}>{words}</option>)}
          </select>
          <label htmlFor={id + "-details"}>Details (optional)</label>
          <textarea id={id + "-details"} name="details" rows={3} maxLength={1000} />
          {error && <p role="alert">{error}</p>}
          <button type="submit" className="discovery-outline-button" disabled={sending}>
            {sending ? "Sending…" : "Send report"}
          </button>
        </form>
      )}
    </details>
  );
}

export function OpportunityDialog({ opportunity, ref, saved, toggleSave, applyStep, onApply, onConfirmApplied, onNotYet, onHide, idPrefix, isGuest, askedToSignUp, readOnly, preview, previewActions, trackerNotes, trackerStage, onAddToPrep }) {
  // A unique id for the title, so the dialog can be named by it (WCAG). idPrefix keeps it unique
  // when the same job is in two tables (the main list and "Found on the web")
  const titleId = (idPrefix ?? "discovery-dialog-title-") + opportunity.id;
  // true once the deadline has gone by or the posting was taken down: Apply
  // then turns off (see the bottom, and isClosed near the top of this file)
  const closed = isClosed(opportunity);
  // The Apply link, so the answer buttons can put the keyboard focus back on it
  const applyLinkRef = useRef(null);
  const [publicCompany, setPublicCompany] = useState(null);
  const companyRead = useRef(null);

  function readCompanyOnOpen(event) {
    if (preview || !opportunity.employerPosted || event.newState !== "open" || companyRead.current === opportunity.id) return;
    const id = opportunity.id;
    companyRead.current = id;
    api("/jobs/" + encodeURIComponent(id) + "/company").then(({ company }) => {
      if (companyRead.current === id) setPublicCompany({ id, company });
    }).catch(() => {
      if (companyRead.current === id) companyRead.current = null;
    });
  }
  const company = publicCompany?.id === opportunity.id ? publicCompany.company : null;


  // "Yes, I sent it" or "Not yet": the focus goes to Apply first, because both
  // buttons disappear once one is pressed, and the focus would otherwise drop
  // to the top of the pop-up (WCAG). Then the answer runs (onConfirmApplied
  // or onNotYet)
  function answer(runAnswer) {
    applyLinkRef.current?.focus();
    runAnswer();
  }
  // When it was posted (see postedOf above)
  const posted = postedOf(opportunity);
  const reportAccount = preview ? null : loggedInId();

  // Opening an external link still works if the request can't be sent.
  function countApplyPress() {
    if (opportunity.employerPosted) {
      void api("/apply-presses", {
        method: "POST", keepalive: true, body: JSON.stringify({ job_id: opportunity.id }),
      }).catch(() => {});
    }
  }

  // Clicking the dark area around the pop-up closes it. The <dialog> has no
  // padding of its own, so a click whose target is the <dialog> itself (not
  // something inside it) must be on that dark area.
  // event.target = what was clicked; event.currentTarget = the <dialog>.
  function closeIfOutside(event) {
    if (event.target === event.currentTarget) {
      event.currentTarget.close();
    }
  }

  return (
    // aria-labelledby names the pop-up with its title (WCAG)
    <dialog
      ref={ref}
      className="discovery-dialog"
      aria-labelledby={titleId}
      onClick={closeIfOutside}
      onToggle={readCompanyOnOpen}
    >
      {/* The top: the square logo, the title with who, where, and which site we
          found it on under it, then the kind of job as a small tag, and the X */}
      <div className="discovery-dialog-top">
        <span className="discovery-logo" aria-hidden="true">
          {opportunity.initials}
        </span>
        <div className="discovery-dialog-heading-words">
          <h2 id={titleId} className="discovery-dialog-title">
            {opportunity.title}
          </h2>
          <p className="discovery-dialog-facts">
            <OpportunitySource opportunity={opportunity} /> · {opportunity.place}
          </p>
          <p className="discovery-dialog-tags">
            {/* The same colored tag as the table (typeTagClass, further down) */}
            <span className={typeTagClass[opportunity.type]}>{opportunity.type}</span>
          </p>
        </div>
        {/* A form with method="dialog" closes the pop-up when its button is
            pressed, with no extra code. aria-label says what the X does (WCAG). */}
        <form method="dialog">
          <button className="discovery-dialog-close" aria-label="Close">
            <CloseIcon />
          </button>
        </form>
      </div>

      {/* The middle part scrolls if the details are longer than the screen */}
      <div className="discovery-dialog-body">
        {(company?.description || company?.headquarters || company?.website_domain) && (
          <section className="discovery-dialog-company">
            <h3>About the employer</h3>
            {company.description && <p>{company.description}</p>}
            {company.headquarters && <p>Headquarters: {company.headquarters}</p>}
            {company.website_domain && <p>Website: {company.website_domain}</p>}
          </section>
        )}
        {/* The quick facts, as labels and values (dl = description list).
            Real jobs often leave pay or a deadline out, so each one only shows
            when the job has it. "&&" means: only draw the part on the right if
            the left side is there. The whole list is left out if all are missing. */}
        {(posted || opportunity.pay || opportunity.deadline) && (
          <dl className="discovery-dialog-facts-grid">
            {/* "Posted Nov 3, 2026" with "2 weeks ago" under it */}
            {posted && (
              <div>
                <dt>{posted.label}</dt>
                <dd>
                  <time dateTime={posted.time}>
                    {new Date(posted.time).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </time>
                  <span className="discovery-dialog-ago">{timeAgo(posted.time)}</span>
                </dd>
              </div>
            )}
            {opportunity.pay && (
              <div>
                <dt>Pay</dt>
                <dd>{opportunity.pay}</dd>
              </div>
            )}
            {opportunity.deadline && (
              <div>
                <dt>Apply by</dt>
                <dd>
                  <time dateTime={opportunity.deadline}>
                    {formatDate(opportunity.deadline, { month: "short", day: "numeric", year: "numeric" })}
                  </time>
                </dd>
              </div>
            )}
          </dl>
        )}

        {/* "Can I apply?": each thing the job asks for, marked from your
            profile and resume (only on your own list: guests, and a job opened
            from a link, don't have one, so they get "What they're looking for" below) */}
        {opportunity.checklist && (
          <ApplyChecklist items={opportunity.checklist} trackerNotes={trackerNotes} trackerStage={trackerStage} onAddToPrep={onAddToPrep} />
        )}

        {/* How well it fits you, and why (only if your profile says enough) */}
        {opportunity.fit?.score != null && (
          <>
            <h3 className="discovery-dialog-heading">Why it fits you: {opportunity.fit.score}%</h3>
            {opportunity.fit.reasons.length > 0 ? (
              <ul className="discovery-fit-list">
                {opportunity.fit.reasons.map((reason) => (
                  <li key={reason}>{reason}</li>
                ))}
              </ul>
            ) : (
              <p className="discovery-dialog-text">Nothing on your profile matches it yet.</p>
            )}
          </>
        )}

        {opportunity.description && (
          <>
            <h3 className="discovery-dialog-heading">About the role</h3>
            {/* The description is plain text (the backend removes any HTML), and
                React shows it as text, so nothing in it can run as code */}
            <p className="discovery-dialog-text">{opportunity.description}</p>
          </>
        )}

        {opportunity.listingDetails?.length > 0 && (
          <>
            <h3 className="discovery-dialog-heading">Listing details</h3>
            <dl className="discovery-dialog-facts-grid">
              {opportunity.listingDetails.map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {Array.isArray(value) ? (
                      <ul className="discovery-dialog-list">
                        {value.map((line, index) => <li key={index + line}>{line}</li>)}
                      </ul>
                    ) : value}
                  </dd>
                </div>
              ))}
            </dl>
          </>
        )}

        {/* Only if the job lists what they're looking for, and there's no
            "Can I apply?" checklist above (that one already has every line).
            .map() makes one <li> per item, in order. Real posts sometimes say
            the same thing twice, so the key adds the item's place in the list
            (index) to its words, to keep every key different. */}
        {!opportunity.checklist && opportunity.requirements.length > 0 && (
          <>
            <h3 className="discovery-dialog-heading">What they're looking for</h3>
            <ul className="discovery-dialog-list">
              {opportunity.requirements.map((item, index) => (
                <li key={index + item}>{item}</li>
              ))}
            </ul>
          </>
        )}

        {/* Not interested in this company? Its jobs stop showing (you can show
            them again under "More filters"). It closes the pop-up first.
            Not for guests: the public list can't leave companies out */}
        {!isGuest && !preview && onHide && (
          <button
            type="button"
            className="discovery-hide-company"
            onClick={() => {
              ref.current?.close();
              onHide(opportunity.organization);
            }}
          >
            Hide jobs from {opportunity.organization}
          </button>
        )}
        {reportAccount && (
          <ListingReport key={reportAccount + opportunity.id} account={reportAccount} jobId={opportunity.id} />
        )}
      </div>

      {/* The bottom: a note on the left, Save and Apply on the right.
          It stays put while the middle scrolls. */}
      <div className="discovery-dialog-bottom">
        {preview ? <div className="discovery-actions">{previewActions}</div> : (
          <>
            {/* The note, and after Apply, the question "Did you send your
                application?" with Yes and Not yet. Opening the posting isn't the
                same as applying, so the job only moves to Submitted if you say so.
                Not yet keeps it in Saved, so it isn't lost. Saying nothing changes
                nothing (it stays where it was on your tracker, or off it) */}
            <div className="discovery-dialog-note">
              {/* role="status" makes screen readers read the question, and then
                  where the job went, when they appear (WCAG). It's inside the
                  pop-up because while it's open, the page behind it is shut off,
                  and screen readers don't hear messages from there */}
              <p className="discovery-dialog-message" role="status">
                {/* A guest who pressed Save: how to save (SignUpNote). Guests are
                    never asked "Did you send it?", so the rest is for students */}
                {isGuest && askedToSignUp ? (
                  <SignUpNote />
                ) : applyStep === "applied" ? (
                  "Moved to Submitted on My applications."
                ) : applyStep === "later" ? (
                  "Kept on My applications, so you won't lose it."
                ) : applyStep === "asked" ? (
                  "Did you send your application on " + opportunity.organization + "'s site?"
                ) : (
                  opportunity.employerPosted && !closed ? (
                    "Apply on the employer’s site. Never pay to apply or share sensitive information."
                  ) : closed ? "" : "You'll apply on " + opportunity.organization + "'s own site."
                )}
              </p>
              {/* Only while it's asking. The words say what each answer means, so
                  they make sense on their own to screen readers and voice control (WCAG) */}
              {applyStep === "asked" && (
                <>
                  <button type="button" className="discovery-outline-button discovery-small-button" onClick={() => answer(onConfirmApplied)}>
                    Yes, I sent it
                  </button>
                  <button type="button" className="discovery-outline-button discovery-small-button" onClick={() => answer(onNotYet)}>
                    Not yet
                  </button>
                </>
              )}
            </div>
            <div className="discovery-actions">
              {/* aria-label starts with the word you see ("Save" or "Saved"),
                  so voice control users can say what's on the button (WCAG).
                  For guests it isn't an on/off (no aria-pressed): it only shows
                  the sign-up note. Employers and admins don't get one (readOnly) */}
              {!readOnly && (
                <button
                  type="button"
                  className="discovery-outline-button"
                  aria-pressed={isGuest ? undefined : saved}
                  aria-label={(saved ? "Saved " : "Save ") + opportunity.title}
                  onClick={toggleSave}
                >
                  <BookmarkIcon />
                  {saved ? "Saved" : "Save"}
                </button>
              )}
              {/* After the deadline, or once the posting is taken down, Apply turns
                  off and says why ("disabled" also stops it from being clicked or
                  reached with Tab). A paused job says it isn't taking applications
                  right now instead (see isPaused near the top of this file).
                  Before it, Apply opens the original posting in a new tab, so students
                  apply on the real site. It's a link (<a>), not a button, because it
                  goes somewhere. target="_blank" opens a new tab; rel="noopener
                  noreferrer" stops that other site from controlling or seeing this tab.
                  aria-label warns that a new tab opens, and starts with the visible
                  word "Apply" so voice control still works (WCAG). */}
              {closed ? (
                <button type="button" className="discovery-solid-button" disabled>
                  {isPaused(opportunity) ? "Not accepting applications right now" : "Applications closed"}
                </button>
              ) : (
                opportunity.applyUrl && (
                  <a
                    ref={applyLinkRef}
                    href={opportunity.applyUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="discovery-solid-button"
                    aria-label={"Apply to " + opportunity.title + " (opens in a new tab)"}
                    // the posting opens, and the pop-up asks if you applied (see above)
                    onClick={() => {
                      countApplyPress();
                      onApply?.();
                    }}
                    onAuxClick={(event) => {
                      if (event.button === 1) countApplyPress();
                    }}
                  >
                    Apply
                    <ArrowIcon />
                  </a>
                )
              )}
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}

// The colored tag for each kind of job. Each kind has its own color, and
// the word is always written in it too, so it never relies on color alone (WCAG)
const typeTagClass = {
  Internship: "discovery-type-tag discovery-type-internship",
  "Co-op": "discovery-type-tag discovery-type-coop",
  Research: "discovery-type-tag discovery-type-research",
  Program: "discovery-type-tag discovery-type-program",
};

// ---------- What one job's buttons do (a row of the table, or a card) ----------
// useJobActions is our own "hook": a function whose name starts with "use", so it
// can use useState and useRef like a component does. The table's rows
// (OpportunityRow) and the cards (OpportunityCard, in "Picked for you" and the
// high schoolers' groups) both call it, so Save, Apply, "Did you send it?", and
// the prep list work the same way in both, without writing them twice.
// opportunity is the job, and isGuest is true when nobody is logged in.
// It gives back everything the row or card needs:
//   saved, toggleSave           the Save on/off, and what pressing it does
//   announcement                what screen readers hear after Save
//   askedToSignUp               true once a guest pressed Save
//   applyStep, askIfApplied,
//   confirmApplied, notYet      the "Did you send your application?" steps
//   addStepToPrepList           "Add to my prep list" in "Can I apply?"
//   trackerNotes, trackerStage  this job's notes and column on the tracker
//   dialogRef                   a reference to this job's pop-up, so View can open it
function useJobActions(opportunity, isGuest) {
  // The Save button (on/off) is "on" while this job is on the Application
  // tracker. It reads the tracker's list instead of remembering its own, so it
  // stays right when the list changes some other way: your account's list
  // arriving (a job you saved on another device), or Save in another tab.
  // The pop-up uses the same one, so saving in either place saves both.
  const trackerItems = useTrackerItems();
  const saved = trackerItems.some((item) => item.id === opportunity.id);
  // This job on the tracker (undefined if it isn't on it): its notes ("" if
  // none), so "Can I apply?" can show which things are on your prep list
  // already, and its column, for the line that says where the job is
  const trackerItem = trackerItems.find((item) => item.id === opportunity.id);
  const trackerNotes = trackerItem?.notes ?? "";
  const trackerStage = trackerItem?.stage ?? null;
  // What screen readers hear after Save is pressed (see the end of the row or card)
  const [announcement, setAnnouncement] = useState("");
  // true once a guest pressed Save: the row (or card) and the pop-up then say how to sign up
  const [askedToSignUp, setAskedToSignUp] = useState(false);
  // Where Apply is at in the pop-up: "none", "asked" (Apply was pressed, and
  // the pop-up asks if you sent your application), "applied" (you said Yes),
  // or "later" (you said Not yet)
  const [applyStep, setApplyStep] = useState("none");

  // What the tracker keeps with this job (Save, "Yes, I sent it", and "Not
  // yet" all use it), so it can show the job right away, even offline
  const trackerDetails = {
    title: opportunity.title,
    organization: opportunity.organization,
    deadline: opportunity.deadline,
    initials: opportunity.initials,
    link: opportunity.applyUrl ?? null,
  };

  // Apply was pressed: the posting opens in a new tab (the link does that).
  // Opening a posting isn't applying (many students look first, and apply
  // later or never), so nothing moves on the tracker yet: the pop-up asks
  // instead. (Before, Apply moved the job to Submitted right away, so the
  // tracker filled up with jobs nobody had applied to, and their deadlines
  // dropped out of "Due soon".) After Not yet, pressing Apply again asks again;
  // after Yes, it changes nothing. Guests aren't asked: they have no tracker
  // to put the answer on, so Apply only opens the company's site
  function askIfApplied() {
    if (isGuest) return;
    if (applyStep !== "applied") setApplyStep("asked");
  }

  // "Yes, I sent it": the job goes in the tracker's "Submitted" column, dated
  // today, saved or not
  function confirmApplied() {
    markApplied(opportunity.id, trackerDetails);
    setApplyStep("applied");
  }

  // "Not yet": the job goes in the tracker's "Saved" column, so it isn't lost.
  // If it's on the tracker already (in any column), it stays where it is
  function notYet() {
    if (!saved) addToTracker(opportunity.id, trackerDetails);
    setApplyStep("later");
  }

  // Runs when Save is pressed, in the row (or card) or in the pop-up.
  // Saving puts the job in the tracker's "Saved" column; pressing again
  // ("Saved") takes it off the tracker. Either way, it's saved to your account.
  // The title, company, deadline, and initials are kept with it, so the
  // tracker can show the job right away (and when the server can't be reached).
  // A guest has no tracker (it's saved with an account), so Save shows how to
  // sign up instead, and nothing is saved
  function toggleSave() {
    if (isGuest) {
      setAskedToSignUp(true);
      return;
    }
    if (saved) {
      removeFromTracker(opportunity.id);
      setAnnouncement("");
    } else {
      setAnnouncement("Saved to My applications.");
      addToTracker(opportunity.id, trackerDetails);
    }
    // (No more to do: the list changed, so this button and "On your tracker"
    // at the top redraw by themselves)
  }
  // "Add to my prep list" (in the pop-up's "Can I apply?"): the job goes in
  // Preparing on the tracker, with this step in its notes. Gives back what
  // happened, for the line that says so (see addToPrepList in data/tracker.js)
  function addStepToPrepList(step) {
    return addToPrepList(opportunity.id, trackerDetails, step);
  }

  // A reference to this job's pop-up, so "View" can open it
  const dialogRef = useRef(null);

  return {
    saved,
    toggleSave,
    announcement,
    askedToSignUp,
    applyStep,
    askIfApplied,
    confirmApplied,
    notYet,
    addStepToPrepList,
    trackerNotes,
    trackerStage,
    dialogRef,
  };
}

// One row of the table: one opportunity.
// props.opportunity is one { } from the opportunities list.
function OpportunityRow(props) {
  // A shorter name, so we can write opportunity.title instead of props.opportunity.title.
  const opportunity = props.opportunity;
  // When it was posted (see postedOf near the top of this file)
  const posted = postedOf(opportunity);
  // true when you can't apply anymore (see isClosed near the top of this file)
  const closed = isClosed(opportunity);
  // true when nobody is logged in (see "Guests" near the top of this file)
  const isGuest = props.isGuest === true;
  // What Save, Apply, and the pop-up do (see useJobActions above). The { } on the
  // left "unpacks" what it gives back into separate names, so the rest of the row
  // can write saved instead of actions.saved
  const {
    saved,
    toggleSave,
    announcement,
    askedToSignUp,
    applyStep,
    askIfApplied,
    confirmApplied,
    notYet,
    addStepToPrepList,
    trackerNotes,
    trackerStage,
    dialogRef,
  } = useJobActions(opportunity, isGuest);

  // A reference to this row's View button (see the useEffect below)
  const viewButtonRef = useRef(null);

  // If a link sent you here for THIS job ("/discovery?job=..."), open its
  // pop-up as soon as the row is on the screen. props.openOnArrival is true
  // only for that job. After opening, props.onOpened clears the "?job=...", so
  // the pop-up doesn't open again by itself (for example after switching tabs).
  const openOnArrival = props.openOnArrival;
  const onOpened = props.onOpened;
  useEffect(() => {
    // ".open" is true if the pop-up is already open. Opening it twice would
    // cause an error, so only open it if it isn't open yet.
    if (openOnArrival && !dialogRef.current.open) {
      // Focus this row's View button first: closing a pop-up puts the focus
      // back where it was before it opened. Coming from a link, nothing had
      // the focus yet, so keyboard users would land back at the top of the page
      viewButtonRef.current.focus();
      dialogRef.current.showModal();
      onOpened();
    }
    // (dialogRef comes from useJobActions, so it's listed too. A ref is the same
    // object on every draw, so it never makes this run again by itself)
  }, [openOnArrival, onOpened, dialogRef]);

  return (
    <tr className="discovery-row">
      {/* Role: the square logo, the title, and the organization (with which
          site we found the job on: every outside job says where it's from).
          data-label is the column's name, shown above each piece on phones,
          where the table turns into one small box per opportunity (index.css) */}
      <td className="discovery-cell-role" data-label="Role">
        <span className="discovery-role">
          {/* The square logo (decoration: the name is in the words) */}
          <span className="discovery-logo" aria-hidden="true">
            {opportunity.initials}
          </span>
          <span className="discovery-role-words">
            {/* The title opens the pop-up too, since it's what people click first.
                aria-haspopup tells screen readers a pop-up will open (WCAG) */}
            <button
              type="button"
              className="discovery-role-title"
              aria-haspopup="dialog"
              onClick={() => dialogRef.current.showModal()}
            >
              {opportunity.title}
            </button>
            <span className="discovery-role-org">
              <OpportunitySource opportunity={opportunity} />
            </span>
            {/* "Posted 3 days ago". <time> holds the exact time for computers */}
            {posted && (
              <span className="discovery-role-posted">
                {posted.label} <time dateTime={posted.time}>{timeAgo(posted.time)}</time>
              </span>
            )}
            {/* How well it fits you (the pop-up says why) */}
            {opportunity.fit?.score != null && <span className="discovery-fit">{opportunity.fit.score}% fit</span>}
          </span>
        </span>
      </td>

      <td data-label="Type">
        <span className={typeTagClass[opportunity.type]}>{opportunity.type}</span>
      </td>

      <td data-label="Location">{opportunity.place}</td>

      {/* Many real jobs don't say what they pay, so this says so instead of
          leaving the box empty ("??" = use "Not listed" if pay is null).
          The words are in their own box (discovery-pay-words): short pay
          ("$27–30/hr") stays on one line, and the long sentence some job sites
          send wraps onto a few lines, instead of stretching the Pay column so
          far that Save and View were cut off at the right edge */}
      <td data-label="Pay">
        <span className="discovery-pay-words">{opportunity.pay ?? "Not listed"}</span>
      </td>

      <td data-label="Apply by">
        <span className="discovery-apply-by">
          {/* Many real jobs don't list a deadline, so this says so instead of a
              broken date. "? :" picks one of the two */}
          {opportunity.deadline ? (
            // <time> marks this as a date for computers, using the
            // year-month-day version in dateTime
            <time dateTime={opportunity.deadline}>
              {formatDate(opportunity.deadline, { month: "short", day: "numeric", year: "numeric" })}
            </time>
          ) : (
            "No deadline listed"
          )}
          {/* "Due soon" when it's within a week, and "Closed" once the deadline
              has gone by or the posting was taken down (see isClosed), even
              with no deadline ("Paused" for a paused one, see isPaused).
              Written out, not only a color (WCAG) */}
          {!closed && isDueWithin(opportunity.deadline, 7) && <span className="discovery-due-tag">Due soon</span>}
          {closed && <span className="discovery-due-tag discovery-closed-tag">{isPaused(opportunity) ? "Paused" : "Closed"}</span>}
        </span>
      </td>

      <td className="discovery-cell-actions">
        <span className="discovery-actions">
          {/* Save: an on/off button. !saved flips true to false and false
              to true. aria-pressed tells screen readers if it's on (WCAG).
              aria-label says which opportunity, because every row has a
              Save button. It starts with the visible word ("Save" or
              "Saved") so voice control still works (WCAG). For guests it
              isn't an on/off (no aria-pressed): it shows the sign-up note.
              Employers and admins don't get one (props.readOnly, see "Guests") */}
          {!props.readOnly && (
            <button
              type="button"
              className="discovery-outline-button discovery-small-button"
              aria-pressed={isGuest ? undefined : saved}
              aria-label={(saved ? "Saved " : "Save ") + opportunity.title}
              onClick={toggleSave}
            >
              <BookmarkIcon />
              {saved ? "Saved" : "Save"}
            </button>
          )}

          {/* Opens this row's pop-up. showModal() is the <dialog>'s own
              "open as a pop-up" command (WCAG: see OpportunityDialog above) */}
          <button
            type="button"
            className="discovery-solid-button discovery-small-button"
            aria-label={"View " + opportunity.title}
            aria-haspopup="dialog"
            ref={viewButtonRef}
            onClick={() => dialogRef.current.showModal()}
          >
            View
            <ArrowIcon />
          </button>
        </span>

        {/* Hidden on screen. Screen readers hear it when Save is pressed (WCAG).
            Only then: not when "saved" changes by itself (your account's list
            arriving would otherwise make every saved row speak at once).
            For guests it's on screen instead, under the buttons, since it has
            the Sign up and Log in links: empty until Save is pressed */}
        {isGuest ? (
          <span className="discovery-guest-note" role="status">
            {askedToSignUp && <SignUpNote />}
          </span>
        ) : (
          <span className="sr-only" role="status">
            {announcement}
          </span>
        )}

        {/* The pop-up. It's on the page all the time but hidden until it's opened. */}
        <OpportunityDialog
          opportunity={opportunity}
          ref={dialogRef}
          saved={saved}
          toggleSave={toggleSave}
          applyStep={applyStep}
          onApply={askIfApplied}
          onConfirmApplied={confirmApplied}
          onNotYet={notYet}
          onHide={props.onHide}
          idPrefix={props.idPrefix}
          isGuest={isGuest}
          askedToSignUp={askedToSignUp}
          readOnly={props.readOnly}
          trackerNotes={trackerNotes}
          trackerStage={trackerStage}
          // not for guests (no tracker), the same as Save and Apply. A guest
          // never gets a checklist, but a list from before logging out in
          // another tab can still be on the screen for a moment
          onAddToPrep={isGuest ? undefined : addStepToPrepList}
        />
      </td>
    </tr>
  );
}

// One card: one opportunity, in "Picked for you" (PickedForYou) and in the high
// schoolers' groups (KindGroups). It does everything a row of the table does
// (useJobActions above), in a box instead of a row: the title (it opens the
// pop-up), the company, the kind of job and how well it fits you, then three
// facts (what it costs or pays, when to apply by, and where), then Save and View.
// props.opportunity is the job, props.isGuest is true when nobody is logged in,
// props.readOnly is true for an employer or admin (no Save, see "Guests" near the top),
// props.onHide is "Hide jobs from ..." in its pop-up, and props.idPrefix starts
// the id of its pop-up's title. The same job can be in the table, the shelf, and
// a group at once, and an id must never be on a page twice (aria-labelledby has
// to find the right title, WCAG), so each place passes its own.
// (A card never uses the table's classes, discovery-row or discovery-table:
// other parts of the site, and the tests, look for those to find the table's rows)
function OpportunityCard(props) {
  const opportunity = props.opportunity;
  // true when you can't apply anymore (see isClosed near the top of this file)
  const closed = isClosed(opportunity);
  // true when nobody is logged in (see "Guests" near the top of this file)
  const isGuest = props.isGuest === true;
  // The same Save, Apply, and pop-up as a row of the table (see useJobActions)
  const {
    saved,
    toggleSave,
    announcement,
    askedToSignUp,
    applyStep,
    askIfApplied,
    confirmApplied,
    notYet,
    addStepToPrepList,
    trackerNotes,
    trackerStage,
    dialogRef,
  } = useJobActions(opportunity, isGuest);

  return (
    <li className="discovery-card">
      {/* The top: the square logo, then the title, the company, and the tags */}
      <div className="discovery-role">
        {/* The square logo (decoration: the name is in the words) */}
        <span className="discovery-logo" aria-hidden="true">
          {opportunity.initials}
        </span>
        <div className="discovery-role-words">
          {/* The title is a heading (h3, under the shelf's or the group's h2), so
              screen reader users can jump from card to card. Inside it is a
              button, because pressing the title opens the pop-up (aria-haspopup
              tells screen readers a pop-up will open, WCAG) */}
          <h3>
            <button
              type="button"
              className="discovery-role-title"
              aria-haspopup="dialog"
              onClick={() => dialogRef.current.showModal()}
            >
              {opportunity.title}
            </button>
          </h3>
          <span className="discovery-role-org">
            <OpportunitySource opportunity={opportunity} />
          </span>
          {/* The kind of job (the same colored tag as the table) and how well it fits you */}
          <span className="discovery-card-tags">
            <span className={typeTagClass[opportunity.type]}>{opportunity.type}</span>
            {opportunity.fit?.score != null && <span className="discovery-fit">{opportunity.fit.score}% fit</span>}
          </span>
        </div>
      </div>

      {/* The three facts, as labels and values (dl = description list). Each one
          says so when the job doesn't list it, instead of leaving a gap */}
      <dl className="discovery-card-facts">
        {/* What it pays, or for a program, what it costs ("Costs $4,000", "Free") */}
        <dt>Cost or pay</dt>
        <dd>{opportunity.pay ?? "Not listed"}</dd>
        <dt>Apply by</dt>
        <dd>
          <span className="discovery-apply-by">
            {opportunity.deadline ? (
              // <time> marks this as a date for computers
              <time dateTime={opportunity.deadline}>
                {formatDate(opportunity.deadline, { month: "short", day: "numeric", year: "numeric" })}
              </time>
            ) : (
              "No deadline listed"
            )}
            {/* "Due soon" within a week, "Closed" once you can't apply anymore
                ("Paused" for a paused one: the same as the table). Written out,
                not only a color (WCAG) */}
            {!closed && isDueWithin(opportunity.deadline, 7) && <span className="discovery-due-tag">Due soon</span>}
            {closed && <span className="discovery-due-tag discovery-closed-tag">{isPaused(opportunity) ? "Paused" : "Closed"}</span>}
          </span>
        </dd>
        <dt>Where</dt>
        <dd>{opportunity.place}</dd>
      </dl>

      {/* Save and View, the same buttons as a row of the table: aria-label says
          which job (every card has them), starting with the word you see, so
          voice control still works (WCAG). For guests Save isn't an on/off (no
          aria-pressed): it shows the sign-up note. Employers and admins don't
          get Save at all (props.readOnly, see "Guests" near the top) */}
      <span className="discovery-actions">
        {!props.readOnly && (
          <button
            type="button"
            className="discovery-outline-button discovery-small-button"
            aria-pressed={isGuest ? undefined : saved}
            aria-label={(saved ? "Saved " : "Save ") + opportunity.title}
            onClick={toggleSave}
          >
            <BookmarkIcon />
            {saved ? "Saved" : "Save"}
          </button>
        )}
        <button
          type="button"
          className="discovery-solid-button discovery-small-button"
          aria-label={"View " + opportunity.title}
          aria-haspopup="dialog"
          onClick={() => dialogRef.current.showModal()}
        >
          View
          <ArrowIcon />
        </button>
      </span>

      {/* What screen readers hear after Save, like a row of the table. For
          guests it's on screen, under the buttons, since it has the Sign up and
          Log in links: empty until Save is pressed */}
      {isGuest ? (
        <span className="discovery-guest-note" role="status">
          {askedToSignUp && <SignUpNote />}
        </span>
      ) : (
        <span className="sr-only" role="status">
          {announcement}
        </span>
      )}

      {/* The pop-up, hidden until it's opened (see OpportunityDialog) */}
      <OpportunityDialog
        opportunity={opportunity}
        ref={dialogRef}
        saved={saved}
        toggleSave={toggleSave}
        applyStep={applyStep}
        onApply={askIfApplied}
        onConfirmApplied={confirmApplied}
        onNotYet={notYet}
        onHide={props.onHide}
        idPrefix={props.idPrefix}
        isGuest={isGuest}
        askedToSignUp={askedToSignUp}
        readOnly={props.readOnly}
        trackerNotes={trackerNotes}
        trackerStage={trackerStage}
        onAddToPrep={isGuest ? undefined : addStepToPrepList}
      />
    </li>
  );
}

// The words on each "Want more?" button. The backend sends what it found
// (backend/src/jobs.ts, pickJobs): { kind, count, and within or majors }
function suggestionWords(suggestion) {
  const count = suggestion.count.toLocaleString();
  if (suggestion.kind === "wider") return "Show " + count + " more within " + suggestion.within + " miles";
  if (suggestion.kind === "remote") return "See " + count + " remote " + (suggestion.count === 1 ? "job" : "jobs") + " instead";
  return "Add " + count + " from related fields (" + suggestion.majors.join(", ") + ")";
}

// "Want more?": when only a few jobs match, buttons that widen the search, so a
// small city or a narrow major isn't a dead end. props.suggestions is the
// backend's list, props.onPick(suggestion) changes the filters to match it.
// props.inBox is true inside "No opportunities match" (it has its own box there)
function MoreSuggestions(props) {
  if (props.suggestions.length === 0) return null;
  const list = (
    // a list, so screen readers say how many buttons there are (WCAG)
    <ul className="discovery-suggestion-list">
      {props.suggestions.map((suggestion) => (
        // kind is different for each one, so it works as the key
        <li key={suggestion.kind}>
          <button type="button" className="discovery-outline-button" onClick={() => props.onPick(suggestion)}>
            {suggestionWords(suggestion)}
          </button>
        </li>
      ))}
    </ul>
  );
  if (props.inBox) return list;
  const word = props.total === 1 ? "opportunity matches" : "opportunities match";
  return (
    <div className="discovery-suggestions">
      <p className="discovery-suggestions-text">
        Only {props.total} {word}. Want more?
      </p>
      {list}
    </div>
  );
}

// How many jobs each page has: the same as PAGE_SIZE in backend/src/jobs.ts
const pageSize = 50;

// What the list shows while jobs are on their way (the first time, and after
// Previous or Next): props.words, like "Loading opportunities...", with the
// green loading bar under them (LoadingBar above), over six gray bars in the
// shape of the table's rows. The gray bars fade in and out, one row after
// another, so it's clear the page is working and not stuck (index.css, "While
// the jobs are loading"; nothing moves if motion is turned off).
// role="status" reads the words out when they appear, and the bars are only a
// picture, so screen readers skip them (aria-hidden) (WCAG)
function LoadingRows(props) {
  return (
    <div className="discovery-loading">
      {/* The top of the box: the words, and the green bar under them */}
      <div className="discovery-loading-top">
        {/* props.quiet: another status line reads these words out (after
            Previous or Next, see ResultsSection), so this one isn't a status
            too, or screen readers could say it twice */}
        <p className="discovery-loading-words" role={props.quiet ? undefined : "status"}>
          {props.words}
        </p>
        <LoadingBar className="discovery-list-progress" />
      </div>
      <div aria-hidden="true">
        {/* Six pretend rows. They never change, so their number works as the key */}
        {[1, 2, 3, 4, 5, 6].map((row) => (
          <div key={row} className="discovery-loading-row">
            <div className="discovery-loading-role">
              <span className="discovery-loading-bar discovery-loading-title" />
              <span className="discovery-loading-bar discovery-loading-company" />
            </div>
            <span className="discovery-loading-bar discovery-loading-fact" />
            <span className="discovery-loading-bar discovery-loading-fact" />
            <span className="discovery-loading-bar discovery-loading-fact" />
          </div>
        ))}
      </div>
    </div>
  );
}

// The list of opportunities: the table, with the count and the page buttons
// (Previous, "Page 2 of 14", Next) under it. What's inside depends on what's
// happening (see ResultsBody below). The heading always comes first, so React
// keeps the same heading on the page whatever is under it: Previous and Next
// move the keyboard focus onto it (they find it by its id), and the focus stays
// there while the next page loads
function ResultsSection(props) {
  return (
    // aria-labelledby names this section with the heading's words (WCAG)
    <section className="discovery-results" aria-labelledby="discovery-results-title">
      {/* A heading for screen readers only (sr-only), so the list has a
          name in the page's outline. The tabs already show it on screen.
          tabIndex -1 lets Previous and Next move the focus here, so the
          keyboard starts from the top of the new page, without making it a
          stop when you press Tab (WCAG) */}
      <h2 id="discovery-results-title" className="sr-only" tabIndex={-1}>
        Opportunities
      </h2>
      {/* What screen readers hear after Previous or Next: "Loading page 2...",
          then "Page 2 of 14" (or why it couldn't load). Screen readers only
          read a role="status" out when its words CHANGE, and the boxes under
          it are swapped for new ones on every page, so this one stays on the
          page the whole time, and only its words change (WCAG) */}
      <p className="sr-only" role="status">
        {props.pageNote}
      </p>
      <ResultsBody {...props} />
    </section>
  );
}

// What's under the list's heading.
// props.results is what the backend sent ({ list, total, more, page }), or null
// while the first answer is on its way. props.loadError is true if getting them
// failed (props.retry tries again). props.updating is true while new filters
// are loading (the old list stays on screen until then). props.pageLoading is
// the page on its way after Previous or Next (0 when there isn't one), and
// props.goToPage(n) asks for page n. props.pageProblem says why a page
// couldn't be loaded ("" when it could). props.isGuest is true when nobody is
// logged in (each row then works the guest way, see OpportunityRow), and
// props.readOnly is true for an employer or admin (rows without Save, see "Guests")
function ResultsBody(props) {
  // If getting them failed, say so in place of the table, with "Try again".
  // role="status" reads it out when it appears (WCAG).
  // It reuses the "nothing here" box below, so it needs no new styles.
  if (props.loadError) {
    return (
      <div className="discovery-empty" role="status">
        <p className="discovery-empty-title">Couldn't load opportunities</p>
        <p className="discovery-empty-text">Check your connection, then try again.</p>
        <button type="button" className="discovery-outline-button" onClick={props.retry}>
          Try again
        </button>
      </div>
    );
  }

  // The first answer is still on its way
  if (props.results === null) {
    return <LoadingRows words="Loading opportunities..." />;
  }

  // Previous or Next was pressed, and that page is on its way. quiet: the
  // words are read out by the status line in ResultsSection instead
  if (props.pageLoading) {
    return <LoadingRows words={"Loading page " + props.pageLoading + "..."} quiet />;
  }

  const shown = props.results.list;
  // Which page this is (1, 2, 3...)
  const page = props.results.page;

  // A page after the first with nothing on it. It can happen when exactly 50
  // or 100 match (the guests' list can't tell there's no next page until it
  // asks), or when jobs closed since the last page. Say so, with a way back
  if (shown.length === 0 && page > 1) {
    return (
      <div className="discovery-empty">
        <p className="discovery-empty-title">No more opportunities</p>
        <p className="discovery-empty-text">That's the end of the list.</p>
        <button type="button" className="discovery-outline-button" onClick={() => props.goToPage(page - 1)}>
          Back to page {page - 1}
        </button>
      </div>
    );
  }
  // how many match in all, or null for guests (the public list doesn't say)
  const total = props.results.total;
  // the "Want more?" buttons, but not while new filters load (they'd be for the old ones)
  const suggestions = props.updating ? [] : props.results.suggestions;
  // "opportunity" for 1, "opportunities" for anything else.
  const word = (total ?? shown.length) === 1 ? "opportunity" : "opportunities";
  // How many jobs this page really has: a job a "?job=" link opened can be
  // added at the top of page 1 (extra: 1, see shownResults in Discovery), and
  // it isn't counted
  const onThisPage = shown.length - (props.results.extra ?? 0);
  // Where this page starts and ends in the whole list: page 1 is 1 to 50,
  // page 2 is 51 to 100, and so on
  const first = (page - 1) * pageSize + 1;
  const last = first + onThisPage - 1;
  // How many pages there are in all, or null for guests (the public list doesn't
  // say how many match). Math.ceil rounds up: 61 jobs is 2 pages
  const pageCount = total === null ? null : Math.max(1, Math.ceil(total / pageSize));
  // The words under the table:
  // - everything fits on one page: "Showing 6 of 6 opportunities"
  // - more than one page: "Showing 51 to 100 of 1,234 opportunities"
  // - guests (no total, and always newest first): "Showing the 50 newest
  //   opportunities" on page 1, then "Showing opportunities 51 to 100, newest first"
  let countWords;
  if (total === null) {
    countWords =
      page === 1
        ? "Showing the " + onThisPage.toLocaleString() + " newest " + word
        : "Showing " + word + " " + first.toLocaleString() + " to " + last.toLocaleString() + ", newest first";
  } else if (pageCount === 1) {
    countWords = "Showing " + onThisPage.toLocaleString() + " of " + total.toLocaleString() + " " + word;
  } else {
    countWords = "Showing " + first.toLocaleString() + " to " + last.toLocaleString() + " of " + total.toLocaleString() + " " + word;
  }
  // What the table is sorted by, for screen readers
  const sortWords = { newest: "newest first", fit: "best fit first", deadline: "soonest deadline first", company: "by company, A to Z" };

  return (
    // <> </> groups the pieces without adding another box around them
    <>
      {/* If nothing passes the filters, show a message and a way back.
          Otherwise, show the table. "? :" picks one of the two. */}
      {shown.length === 0 ? (
        <div className="discovery-empty">
          <p className="discovery-empty-title">No opportunities match</p>
          <p className="discovery-empty-text">
            {suggestions.length > 0 ? "Try one of these to see more:" : "Try different words, fewer filters, or another tab."}
          </p>
          <MoreSuggestions suggestions={suggestions} onPick={props.onSuggestion} inBox />
          <button type="button" className="discovery-outline-button" onClick={props.showAll}>
            Clear filters
          </button>
        </div>
      ) : (
        <>
        {/* "Only 1 opportunity matches. Want more?" (only when a few match) */}
        <MoreSuggestions suggestions={suggestions} total={total} onPick={props.onSuggestion} />
        {/* The white box around the table. On small screens the table can't
            fit, so it turns into one box per opportunity instead (index.css) */}
        <div className="discovery-table-box">
          <table className="discovery-table">
            {/* The table's name, for screen readers (WCAG) */}
            <caption className="sr-only">Opportunities, {sortWords[props.sortBy]}</caption>
            <thead>
              <tr>
                {/* scope="col" tells screen readers each one names a column (WCAG) */}
                <th scope="col">Role</th>
                <th scope="col">Type</th>
                <th scope="col">Location</th>
                <th scope="col">Pay</th>
                <th scope="col">Apply by</th>
                {/* The buttons' column has no words on screen, but screen readers get a name */}
                <th scope="col">
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {shown.map((opportunity) => (
                <OpportunityRow
                  key={opportunity.id}
                  opportunity={opportunity}
                  // true only for the job a "?job=" link points to (see Discovery below)
                  openOnArrival={opportunity.id === props.openJobId}
                  onOpened={props.onOpened}
                  onHide={props.onHide}
                  isGuest={props.isGuest}
                  readOnly={props.readOnly}
                />
              ))}
            </tbody>
          </table>

          {/* The bottom of the box: the count (or why a page couldn't be
              loaded), and the page buttons if there's more than one page.
              role="status" reads the new words out when they change (WCAG) */}
          <div className="discovery-more-row">
            <p className="discovery-results-count" role="status">
              {props.updating ? "Updating..." : props.pageProblem || countWords}
            </p>
            {(page > 1 || props.results.more) && (
              // <nav> with a name, so screen readers can find the page buttons (WCAG).
              // Both buttons are turned off while new filters load (they'd be
              // for the old list), Previous on the first page, and Next on the last
              <nav className="discovery-pages" aria-label="Pages of opportunities">
                <button
                  type="button"
                  className="discovery-outline-button"
                  onClick={() => props.goToPage(page - 1)}
                  disabled={page === 1 || props.updating}
                >
                  Previous
                </button>
                <span className="discovery-page-number">
                  {pageCount === null ? "Page " + page : "Page " + page + " of " + pageCount}
                </span>
                <button
                  type="button"
                  className="discovery-outline-button"
                  onClick={() => props.goToPage(page + 1)}
                  disabled={!props.results.more || props.updating}
                >
                  Next
                </button>
              </nav>
            )}
          </div>
        </div>
        </>
      )}
    </>
  );
}

// ---------- High schoolers: cards grouped by kind (step 5) ----------
// Instead of one long table, high schoolers (and guests on the high school list)
// see their opportunities in three groups on the All tab: Programs,
// Internships, and Research, 3 cards each, with "See all" to open the table for
// that kind. ("One list", next to the tabs, switches back to the table.)
// Co-ops aren't grouped (high schoolers can rarely do one); they're still in
// One list and in "Match your filters".

// The groups, in order: the tab "See all" switches to, the heading, and the
// words for one and for many ("See all 24 programs")
const groupKinds = [
  { tab: "Program", title: "Programs", one: "program", many: "programs" },
  { tab: "Internship", title: "Internships", one: "internship", many: "internships" },
  { tab: "Research", title: "Research", one: "research position", many: "research positions" },
];

// The words on a group's "See all" button. total is how many match, or null for
// guests (the public list doesn't say how many)
function seeAllWords(kind, total) {
  if (total === null) return "See all " + kind.many;
  if (total === 1) return "See the 1 " + kind.one;
  return "See all " + total.toLocaleString() + " " + kind.many;
}

// The three groups. What's passed in:
//   queries   one address per group (in groupKinds' order), made like the list's
//             with that kind's tab picked, so each group follows the search, the
//             filters, Sort, and "Show only these" (see DiscoveryPage)
//   tries     goes up after Refresh or "Try again": the groups load again too
//   isGuest   true when nobody is logged in (the cards then work the guest way)
//   readOnly  true for an employer or admin: cards without Save (see "Guests" near the top)
//   hidden, onHide   the hidden companies, and "Hide jobs from ..." in a card's pop-up
//   onSeeAll  what "See all" runs, with the group's tab (it switches to the table)
//   onRetry   "try again" when a group couldn't load (the groups load again)
//   fallback  what to show instead when all three groups are empty: the table
//             (ResultsSection), which then shows any co-ops, or "No opportunities
//             match" with its "Clear filters"
function KindGroups(props) {
  // The addresses as one piece of text, so the groups only load again when one really changes
  const key = props.queries.join("\n");
  // What the backend sent: { key (which addresses it's for), kinds: one { list
  // (the first 3), total, failed } per group }, or null until the first answer
  const [groups, setGroups] = useState(null);
  // The groups on screen, to check whether one of their pop-ups is open (see below)
  const groupsRef = useRef(null);
  // What the last answer showed: null before the first one, then true (all three
  // empty, so the table shows instead) or false (the groups). See the focus fix below
  const lastShown = useRef(null);
  // true when all three groups are empty (or couldn't be loaded): the table instead
  const allEmpty = groups !== null && groups.kinds.every((group) => group.list.length === 0);

  // Switching between the groups and the table removes whatever had the keyboard
  // focus (say, "Clear filters" in the table's "No opportunities match", or a card
  // that "Hide jobs from ..." took away), and the focus would drop to the top of
  // the page. So when that happens, it goes to the first heading of what's shown
  // now (WCAG). Not on the first answer: nothing had the focus yet
  useEffect(() => {
    if (groups === null) return;
    const before = lastShown.current;
    lastShown.current = allEmpty;
    if (before === null || before === allEmpty) return;
    if (document.activeElement && document.activeElement !== document.body) return;
    const heading = allEmpty ? document.getElementById("discovery-results-title") : document.querySelector(".discovery-group-title");
    heading?.focus();
  }, [groups, allEmpty]);

  // Loads the three groups at once whenever the filters change (and after
  // Refresh or "Try again"). It waits 0.3 seconds like the list, so typing a
  // word is one set of requests, not one per letter. Promise.allSettled waits
  // for all three, even when one fails, so one group failing doesn't lose the
  // other two. The old cards stay on screen until the new ones arrive
  useEffect(() => {
    let ignore = false;
    const timer = setTimeout(() => {
      Promise.allSettled(key.split("\n").map((query) => fetchPage(query, 1))).then((answers) => {
        if (ignore) return;
        // A card's pop-up is open (say, Refresh finished while you were saving a
        // job): keep these cards, or the pop-up would vanish from under you and
        // take the keyboard focus with it (WCAG). The next change catches up
        if (groupsRef.current?.querySelector("dialog[open]")) return;
        setGroups({
          key: key,
          kinds: answers.map((answer) =>
            answer.status === "fulfilled"
              ? { list: answer.value.list.slice(0, 3), total: answer.value.total, failed: false }
              : { list: [], total: null, failed: true },
          ),
        });
      });
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [key, props.tries]);

  // All three empty (or couldn't be loaded): the table instead (see fallback above)
  if (allEmpty) return props.fallback;

  // true while the groups on screen are for older filters
  const updating = groups !== null && groups.key !== key;
  // Companies you've just hidden: their cards go away right away
  const hiddenNames = props.hidden.map((name) => name.toLowerCase());

  // What screen readers hear when the groups change: "Updating...", then how
  // many match in each group (or, for guests, which groups are showing)
  let statusWords = "";
  if (updating) {
    statusWords = "Updating...";
  } else if (groups !== null) {
    const counts = groupKinds.map((kind, index) => {
      const total = groups.kinds[index].total;
      return total === null ? null : total.toLocaleString() + " " + (total === 1 ? kind.one : kind.many);
    });
    statusWords = counts.includes(null)
      ? "Showing the newest programs, internships, and research positions."
      : counts[0] + ", " + counts[1] + ", and " + counts[2] + " match.";
  }

  return (
    <div className="discovery-groups" ref={groupsRef}>
      {/* One status line for all three groups, always on the page, so screen
          readers hear it when its words change (WCAG) */}
      <p className="sr-only" role="status">
        {statusWords}
      </p>
      {groups === null ? (
        // The first answer is still on its way
        <LoadingRows words="Loading opportunities..." />
      ) : (
        groupKinds.map((kind, index) => {
          const group = groups.kinds[index];
          const shown = group.list.filter((job) => !hiddenNames.includes(String(job.organization).toLowerCase()));
          // The heading's id, for aria-labelledby, and to move the focus there
          const headingId = "discovery-group-title-" + kind.many.replace(/ /g, "-");
          return (
            // aria-labelledby names each group with its heading (WCAG)
            <section key={kind.tab} className="discovery-group" aria-labelledby={headingId}>
              <div className="discovery-group-head">
                {/* tabIndex -1 lets the code below move the focus here, without
                    making it a stop when you press Tab (WCAG) */}
                <h2 id={headingId} className="discovery-group-title" tabIndex={-1}>
                  {kind.title}
                </h2>
                {/* "See all 24 programs": the table, on that kind's tab */}
                {group.list.length > 0 && (
                  <button type="button" className="discovery-outline-button" onClick={() => props.onSeeAll(kind.tab)}>
                    {seeAllWords(kind, group.total)}
                  </button>
                )}
              </div>
              {group.failed ? (
                // A "Try again" right here: the table's own one isn't on screen
                <p className="discovery-tip">
                  Couldn't load {kind.many} right now. Check your connection, then{" "}
                  <button type="button" className="discovery-inline-link" onClick={props.onRetry}>
                    try again
                  </button>
                  .
                </p>
              ) : shown.length === 0 ? (
                <p className="discovery-tip">No {kind.many} match these filters.</p>
              ) : (
                // role="list": Safari's screen reader stops calling a list a list
                // once its bullets are hidden (list-style: none) (WCAG)
                <ul className="discovery-card-list" role="list">
                  {shown.map((opportunity) => (
                    <OpportunityCard
                      key={opportunity.id}
                      opportunity={opportunity}
                      isGuest={props.isGuest}
                      readOnly={props.readOnly}
                      // "Hide jobs from ...": the card is gone, so the keyboard
                      // focus goes to its group's heading instead of dropping to
                      // the top of the page (WCAG)
                      onHide={(company) => {
                        props.onHide(company);
                        document.getElementById(headingId)?.focus();
                      }}
                      idPrefix="discovery-card-dialog-title-"
                    />
                  ))}
                </ul>
              )}
            </section>
          );
        })
      )}
    </div>
  );
}

// The filters, under the tabs. props.filters is what's picked ({ level, setting,
// ... }, see noFilters near the top), and props.change(name, value) changes one.
// "For your major" is a separate on/off (props.forMajor, props.setForMajor),
// because it starts on when your profile has a major. props.majorIgnored is
// true when the backend couldn't use that major (see fetchPage).
// props.hidden is the companies you've hidden, and props.unhide shows one again.
// props.isGuest is true when nobody is logged in: then only the filters the
// public list knows show (Who it's for, Where, Paid only, Verified employers
// only), see guestQueryFor.
// props.hiddenForExperience is how many jobs "Hide jobs that ask for experience"
// left out (null while it's loading).
// props.highSchooler is true for a high schooler (step 5): "For your major" is
// "For your field" for them (a field they're thinking about), and hidden when
// they're "Undecided / exploring" (props.isUndecided), and Posted, Deadline, and
// Paid only make way for four on/off filters made for them: "Free or paid only",
// "Near me or online", "My grade", and "Deadline soon". props.grade is their
// grade (or null), props.nearMe the city "Near me" uses (null when their profile
// has none we can find), and props.gradeIgnored is true when "My grade" was
// skipped (no class year we can read)
function FilterBar(props) {
  const filters = props.filters;
  // true while a box in "More filters" has something in it, so it starts open
  const moreInUse = filters.include || filters.exclude || filters.location || props.hidden.length > 0;
  // The high schoolers' note under the filters: what to add on My info when
  // "Near me or online" or "My grade" can't work yet
  const nearMissing = props.highSchooler && filters.nearMe && props.nearMe === null;
  const gradeMissing = props.highSchooler && filters.myGrade && props.gradeIgnored;
  // The high schoolers' on/off filters (their four, plus "Verified employers
  // only", which everyone gets): the words on each, whether it's on,
  // and what pressing it changes (see change in DiscoveryPage). "My grade" says
  // which grade, like "My grade (12th)", once we know it
  // id is the key React tells them apart by. Not the words: "My grade" becomes
  // "My grade (12th)" once the grade is known, and a changing key would rebuild
  // the button, dropping the keyboard focus if it's on it (WCAG)
  const highSchoolChips = [
    { id: "freeOrPaid", words: "Free or paid only", on: filters.freeOrPaid, flip: () => props.change("freeOrPaid", !filters.freeOrPaid) },
    { id: "nearMe", words: "Near me or online", on: filters.nearMe, flip: () => props.change("nearMe", !filters.nearMe) },
    { id: "myGrade", words: props.grade ? "My grade (" + props.grade + "th)" : "My grade", on: filters.myGrade, flip: () => props.change("myGrade", !filters.myGrade) },
    { id: "deadlineSoon", words: "Deadline soon", on: filters.deadline === "soon", flip: () => props.change("deadline", filters.deadline === "soon" ? "" : "soon") },
    // NEW 2026-12-06 (Anthony): the same "Verified employers only" everyone
    // else gets as a checkbox (below), drawn as a chip to match these
    { id: "employerOnly", words: "Verified employers only", on: filters.employerOnly, flip: () => props.change("employerOnly", !filters.employerOnly) },
  ];

  return (
    // aria-labelledby names the box (WCAG)
    <section className="discovery-filters" aria-labelledby="discovery-filters-title">
      <h2 id="discovery-filters-title" className="sr-only">
        Filters
      </h2>
      <div className="discovery-filter-row">
        {/* "For your major": on/off. Without a major on your profile, it's a
            link to add one instead. The same link shows when the backend skipped
            the major filter (props.majorIgnored): a typed-in major like "General
            Studies" has no words to look for, so the list shows every field, and
            picking a major from the list fixes that. Not for guests: it needs a profile.
            For a high schooler it's "For your field", and it's left out when
            they're "Undecided / exploring" (nothing to filter by). High schoolers
            never get the "Add your major" link either: a field is only a bonus for
            them, so nobody gets pushed to pick one */}
        {!props.isGuest && !(props.highSchooler && (props.isUndecided || !props.major || props.majorIgnored)) && (props.major && !props.majorIgnored ? (
          <button
            type="button"
            className="discovery-chip"
            aria-pressed={props.forMajor}
            onClick={() => props.setForMajor(!props.forMajor)}
          >
            {/* The check mark only shows while it's on; the words say the same */}
            {props.forMajor && <span aria-hidden="true">✓ </span>}
            {/* "and related fields" after you pick "Add ... from related fields" */}
            {props.highSchooler
              ? props.forMajor && props.withRelated
                ? "For your field and related fields"
                : "For your field"
              : props.forMajor && props.withRelated
                ? "For your major and related fields"
                : "For your major"}{" "}
            ({props.major})
          </button>
        ) : (
          <Link to="/my-info#basics" className="discovery-text-link">
            {props.majorIgnored ? "Pick your major from the list for better matches" : "Add your major to see jobs for it"}
            <ArrowIcon />
          </Link>
        ))}

        {/* Each menu has a real label above it (WCAG) */}
        <label className="discovery-filter">
          Who it's for
          <select className="discovery-sort-select" value={filters.level} onChange={(e) => props.change("level", e.target.value)}>
            <option value="">Anyone</option>
            <option value="high-school">High school students</option>
            <option value="college">College students</option>
          </select>
        </label>
        <label className="discovery-filter">
          Where
          <select className="discovery-sort-select" value={filters.setting} onChange={(e) => props.change("setting", e.target.value)}>
            <option value="">Anywhere</option>
            <option value="remote">Remote</option>
            <option value="hybrid">Hybrid</option>
            <option value="on-site">On-site</option>
          </select>
        </label>
        {props.highSchooler ? (
          // High schoolers: their on/off filters (highSchoolChips), drawn like "For your
          // major" (and after it). aria-pressed tells screen readers if each is
          // on, and the check mark shows it on screen (WCAG)
          highSchoolChips.map((chip) => (
            <button key={chip.id} type="button" className="discovery-chip" aria-pressed={chip.on} onClick={chip.flip}>
              {chip.on && <span aria-hidden="true">✓ </span>}
              {chip.words}
            </button>
          ))
        ) : (
          <>
            {/* Posted and Deadline: not for guests, the public list doesn't know them */}
            {!props.isGuest && (
              <>
                <label className="discovery-filter">
                  Posted
                  <select className="discovery-sort-select" value={filters.posted} onChange={(e) => props.change("posted", e.target.value)}>
                    <option value="">Any time</option>
                    <option value="day">In the last day</option>
                    <option value="week">In the last week</option>
                    <option value="month">In the last month</option>
                  </select>
                </label>
                <label className="discovery-filter">
                  Deadline
                  <select className="discovery-sort-select" value={filters.deadline} onChange={(e) => props.change("deadline", e.target.value)}>
                    <option value="">Any</option>
                    <option value="has">Has a deadline</option>
                    <option value="soon">Due in the next 2 weeks</option>
                  </select>
                </label>
              </>
            )}
            <label className="discovery-check">
              <input type="checkbox" checked={filters.paidOnly} onChange={(e) => props.change("paidOnly", e.target.checked)} />
              Paid only
            </label>
            {/* NEW 2026-12-06 (Anthony): only jobs an employer posted on
                ScoutSearch, the ones whose card says "Verified employer", and
                none from the job boards and lists we bring in. Guests get it
                too: the public list can do it (?source=employer) */}
            <label className="discovery-check">
              <input type="checkbox" checked={filters.employerOnly} onChange={(e) => props.change("employerOnly", e.target.checked)} />
              Verified employers only
            </label>
            {/* Leaves out jobs whose post asks for a year or more of work
                experience (an AI read each post), and says how many it left out.
                Off at first. Not for guests: the public list can't do it */}
            {!props.isGuest && (
              <label className="discovery-check">
                <input type="checkbox" checked={filters.hideExperience} onChange={(e) => props.change("hideExperience", e.target.checked)} />
                Hide jobs that ask for experience
                {filters.hideExperience && props.hiddenForExperience !== null && " (" + props.hiddenForExperience.toLocaleString() + " hidden)"}
              </label>
            )}
          </>
        )}
      </div>

      {/* High schoolers: what to add on My info when "Near me or online" or "My
          grade" can't work yet. Always on the page (empty most of the time), so
          screen readers hear it when words arrive (WCAG) */}
      {props.highSchooler && (
        <p className="discovery-near" role="status">
          {nearMissing && (
            <>
              Add your city on{" "}
              <Link to="/my-info#basics" className="discovery-inline-link">
                My info
              </Link>{" "}
              to see jobs near you. Until then, Near me or online shows online ones only.
            </>
          )}
          {nearMissing && gradeMissing && " "}
          {gradeMissing && (
            <>
              Add your class year on{" "}
              <Link to="/my-info#basics" className="discovery-inline-link">
                My info
              </Link>
              , so My grade knows which grade you're in.
            </>
          )}
        </p>
      )}

      {/* <details> opens and closes by itself, and tells screen readers if it's open.
          Not for guests: the public list can't match words, places, or hidden companies */}
      {!props.isGuest && (
        <details className="discovery-more-filters" open={moreInUse ? true : undefined}>
          <summary>More filters</summary>
          <div className="discovery-filter-row">
            {/* aria-describedby reads the tip with the label (WCAG) */}
            <label className="discovery-filter">
              Must mention
              <input
                className="discovery-filter-input"
                type="text"
                placeholder="e.g. Python, Spanish"
                aria-describedby="discovery-words-hint"
                value={filters.include}
                onChange={(e) => props.change("include", e.target.value)}
              />
            </label>
            <label className="discovery-filter">
              Leave out
              <input
                className="discovery-filter-input"
                type="text"
                placeholder="e.g. PhD, US citizen"
                aria-describedby="discovery-words-hint"
                value={filters.exclude}
                onChange={(e) => props.change("exclude", e.target.value)}
              />
            </label>
            <label className="discovery-filter">
              City or state
              <input
                className="discovery-filter-input"
                type="text"
                autoComplete="address-level2"
                placeholder="e.g. Worcester or MA"
                value={filters.location}
                onChange={(e) => props.change("location", e.target.value)}
              />
            </label>
            {/* How far around the city to look. Only shown once the box was
                found as a city (not a state, or a place we couldn't find),
                since it does nothing otherwise. props.nearCity is the last city
                found, so it doesn't flicker while new results load */}
            {filters.location.trim() && props.nearCity && (
              <label className="discovery-filter">
                Distance
                <select className="discovery-sort-select" value={filters.within} onChange={(e) => props.change("within", e.target.value)}>
                  <option value="10">Within 10 miles</option>
                  <option value="25">Within 25 miles</option>
                  <option value="50">Within 50 miles</option>
                  <option value="100">Within 100 miles</option>
                </select>
              </label>
            )}
            {/* Where the backend found the city or state on the map, so you can
                tell if it picked the right Worcester. role="status" reads it out
                when it changes (WCAG). props.near is undefined while it loads,
                and null when the place wasn't found */}
            {filters.location.trim() && (
              <p className="discovery-near" role="status">
                {props.near === undefined
                  ? ""
                  : props.near?.city
                    ? "Within " + props.near.within + " miles of " + props.near.city + "."
                    : props.near?.state
                      ? "Jobs in " + props.near.state + "."
                      : "Couldn't find \"" + filters.location.trim() + "\" on the map, so this matches the words in each job's location."}
              </p>
            )}
          </div>
          <p className="discovery-filter-hint" id="discovery-words-hint">
            Put commas between words. Each one is matched as a whole word in the job's title, description, and requirements.
          </p>

          {props.hidden.length > 0 && (
            <div className="discovery-hidden">
              Hidden companies:
              <ul className="discovery-hidden-list">
                {props.hidden.map((company) => (
                  <li key={company} className="discovery-hidden-item">
                    {company}
                    {/* aria-label says which company (every one has this button) (WCAG) */}
                    <button type="button" className="discovery-unhide" aria-label={"Show " + company + " again"} onClick={() => props.unhide(company)}>
                      Show again
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </details>
      )}

      {props.inUse && (
        <div className="discovery-filter-actions">
          <button type="button" className="discovery-outline-button" onClick={props.clear}>
            Clear filters
          </button>
        </div>
      )}
    </section>
  );
}

// A small tip under the table (it used to be the "Profile boost" box in a
// side column, which the revamp's full-width table doesn't have)
function ProfileTip() {
  return (
    <p className="discovery-tip">
      Best fit uses your major, skills, and what you're looking for (from My info), and your main resume's
      skills and experience. The more you fill in, the better it gets.{" "}
      <Link to="/my-info" className="discovery-text-link">
        Go to My info
        <ArrowIcon />
      </Link>
    </p>
  );
}

// "Search the web": the box under the search bar, once something is typed. An
// AI (Google's Gemini) looks for more internships, co-ops, research positions,
// and programs on the web (POST /api/web-search, backend/src/web-search.ts).
// Only the words in the search bar are sent, never anything from the profile,
// and the box says so every time (the Data Policy says the same). Every job it
// finds is checked on its hiring site first, and saved for everyone.
// props.search is what's typed, props.onFound reloads the list (new jobs are in
// it now), props.onHide is "Hide jobs from this company", and props.hidden is
// the list of companies hidden so far (their jobs aren't shown here either)
function WebSearch(props) {
  // "searching" while it runs, "" otherwise
  const [searching, setSearching] = useState(false);
  // what it says after (read out by screen readers: role="status")
  const [message, setMessage] = useState("");
  // what it found: { words (what was searched), list } or null before the first search
  const [found, setFound] = useState(null);

  const words = props.search.trim();
  // nothing typed and nothing found yet: no box (it only helps a search)
  if (words.replace(/[^\p{L}\p{N}]/gu, "").length < 2 && !found) return null;

  // The jobs found, minus companies hidden with "Hide jobs from this company"
  // (so hiding one in a pop-up takes it out of this table right away too)
  const hiddenNames = (props.hidden ?? []).map((name) => name.toLowerCase());
  const shown = found ? found.list.filter((opportunity) => !hiddenNames.includes(String(opportunity.organization).toLowerCase())) : [];

  async function searchTheWeb() {
    setSearching(true);
    setMessage("Searching the web. This usually takes 10 to 30 seconds...");
    try {
      const body = await api("/web-search", { method: "POST", body: JSON.stringify({ q: words }) });
      const list = Array.isArray(body.jobs) ? body.jobs.map(toOpportunity) : [];
      setFound({ words, list });
      if (list.length === 0) {
        setMessage("The web search didn't find any open postings it could check. Try other words.");
      } else {
        const added = body.added ?? 0;
        setMessage(
          "Found " + list.length + " open " + (list.length === 1 ? "posting" : "postings") +
          (added > 0 ? ", " + added + " of them new to ScoutSearch (now on the list for everyone)." : ", all already on ScoutSearch.")
        );
        // the new ones are in the main list now too (if they match its filters)
        if (added > 0) props.onFound();
      }
    } catch (error) {
      if (error.status === 401) {
        // the login ran out while the page was open
        setMessage("Your login has run out. Log in again, then search once more.");
      } else if (error.status === 400 || error.status === 429 || error.status === 503) {
        // the backend's own words ("You've used today's 10 web searches...")
        setMessage(error.message || "Web search isn't available right now. Try again later.");
      } else {
        // no answer at all, or the server broke: its words ("Database error") wouldn't help
        setMessage("Something went wrong with the web search. Try again in a minute.");
      }
    }
    setSearching(false);
  }

  return (
    <>
      {/* The box: what it does, what's sent, and the button */}
      <div className="discovery-web">
        <div className="discovery-web-words">
          <p className="discovery-web-title">
            {words ? "Not finding it? Search the web for “" + words + "”" : "Search the web"}
          </p>
          {/* Said every time, so nobody sends words without knowing where they go */}
          <p className="discovery-web-note">
            Only these search words go to Google's Gemini AI, never your profile or resume. Google may use them to
            improve its products, so don't type personal details.
          </p>
        </div>
        <button type="button" className="discovery-outline-button" onClick={searchTheWeb} disabled={searching || !words}>
          {searching ? "Searching..." : "Search the web"}
        </button>
      </div>
      <p className="discovery-web-message" role="status">
        {message}
      </p>

      {/* What it found, in the same table as the main list */}
      {shown.length > 0 && (
        <section className="discovery-web-results" aria-labelledby="discovery-web-results-title">
          <h2 id="discovery-web-results-title" className="discovery-web-results-title">
            Found on the web for {"“" + found.words + "”"}
          </h2>
          <div className="discovery-table-box">
            <table className="discovery-table">
              <caption className="sr-only">Opportunities found on the web</caption>
              <thead>
                <tr>
                  <th scope="col">Role</th>
                  <th scope="col">Type</th>
                  <th scope="col">Location</th>
                  <th scope="col">Pay</th>
                  <th scope="col">Apply by</th>
                  <th scope="col">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {shown.map((opportunity) => (
                  <OpportunityRow
                    key={opportunity.id}
                    opportunity={opportunity}
                    openOnArrival={false}
                    onOpened={() => {}}
                    onHide={props.onHide}
                    idPrefix="discovery-web-dialog-title-"
                  />
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

// Waits this many milliseconds (for checking how Refresh is going)
function wait(ms) {
  return new Promise((done) => setTimeout(done, ms));
}

// Syncs the Application tracker with your account when the page opens
// (useTrackerSync in data/tracker.js). It draws nothing. It's its own little
// piece so DiscoveryPage can leave it out: a hook can't be skipped with an "if",
// but a piece of the page can. Only students get it (see DiscoveryPage): guests
// have no tracker, and employers and admins don't use one, so their browser
// never asks the tracker's server route (/api/applications) from here
function TrackerSync() {
  useTrackerSync();
  return null;
}

// DiscoveryPage is the whole page. It puts the pieces above together, and it
// remembers the search, the tab, the sort, and the filters, so everything stays in sync.
// (Discovery, at the bottom of this file, starts a fresh one for each account)
function DiscoveryPage() {
  // Who's logged in, or null for a guest (see "Guests" near the top of this file)
  const loggedInAccount = useLoggedInId();
  // What kind of account that is: "student", "employer", "admin", or null while
  // we don't know yet (data/my-account.js). This browser remembers each account's
  // role from last time, so it's almost always known right away, before the
  // server (which can take a minute to wake up) answers. So students aren't
  // slowed down: a remembered "student" starts loading at once.
  // The rare case: logged in, the server hasn't answered yet, and this browser
  // doesn't remember the role (a new browser, or storage turned off). Then the
  // page waits for the answer (waitingForRole below) instead of guessing:
  // guessing "student" would ask for an employer's /for-me list, and guessing
  // "employer" would show a student the wrong page for a moment.
  // If the server can't be reached at all and the role isn't remembered, it
  // counts as a student, like the top bar does (NavBar.jsx): most accounts are
  // students, and the backend checks every request anyway
  const myAccount = useMyAccount();
  const role = !loggedInAccount ? null : (myAccount.role ?? (myAccount.state === "loading" ? null : "student"));
  // true while a logged-in account's role isn't known yet (see above): only
  // "Loading..." shows, and nothing loads, until it is
  const waitingForRole = Boolean(loggedInAccount) && role === null;
  // "employer" or "admin" when one of them is browsing, or null. They see
  // Opportunities read-only, the way a guest does (see "Guests" near the top)
  const browsingAs = role === "employer" || role === "admin" ? role : null;
  // true for a guest (nobody logged in), and for an employer or admin
  // (browsingAs): both get the public list and the guest version of each part.
  // The few places where they differ check loggedInAccount or browsingAs
  const isGuest = !loggedInAccount || browsingAs !== null;
  // When your last visit to Opportunities was (as text), or null on a first
  // visit or for guests (see data/last-visit.js). Worked out once, when the
  // page opens, so it doesn't change while you're here
  const [since] = useState(() => previousVisit(loggedInAccount));
  // "Show only these" in the "new since your last visit" box (NewMatches): true
  // while the list shows only the jobs that are new since then
  const [onlyNew, setOnlyNew] = useState(false);
  // true once that button has been pressed on this page: then the box stays
  // (see NewMatches), so the button never disappears from under the keyboard focus
  const [usedOnlyNew, setUsedOnlyNew] = useState(false);
  function chooseOnlyNew(on) {
    setOnlyNew(on);
    setUsedOnlyNew(true);
  }
  // The extra info at the end of the address. For "/discovery?job=abc",
  // searchParams.get("job") gives "abc". setSearchParams changes it.
  // (Up here because "?level=" is read when the page opens, below)
  const [searchParams, setSearchParams] = useSearchParams();
  // A direct listing link already tells a guest what they came to read.
  const [arrivedFromListing] = useState(() => Boolean(searchParams.get("job")));
  // What's typed in the search bar. Starts empty.
  const [search, setSearch] = useState("");
  // Which tab is picked. Starts on "All".
  const [picked, setPicked] = useState("All");
  // How the list is sorted: "newest", "fit" (best fit), "deadline", or "company"
  const [sortBy, setSortBy] = useState("newest");
  // The filters (see noFilters near the top)
  const [filters, setFilters] = useState(noFilters);
  // "For your major": null means "you haven't touched it", which means on if
  // your profile has a major. The button sets it to true or false
  const [majorChoice, setMajorChoice] = useState(null);
  // The companies you've hidden (kept in this browser, see loadHidden)
  const [hidden, setHidden] = useState(() => loadHidden());

  // Your profile's major ("" if none, or undecided)
  const profile = useMyProfile(role === "student");
  const major = profile.data.major === undecided ? "" : profile.data.major.trim();
  // true for a high schooler: you picked "high school" yourself (on My info, in
  // the welcome guide, or in "Where are you in school?"). They get their own
  // layout (step 5): cards grouped by kind, and their own filters (see FilterBar)
  const highSchooler = !isGuest && profile.known && profile.data.level === "high-school";
  // true when your major is "Undecided / exploring" (then a high schooler gets no "For your field")
  const isUndecided = profile.data.major === undecided;
  // "For your major" starts on for a college student with a major. For a high
  // schooler it's "For your field", a field they're only thinking about, so it
  // starts off: they're exploring, and it would hide most of what's open to them.
  // Never for guests, employers, or admins (!isGuest): the public list can't
  // filter by major, and an employer's account can still hold an old student profile
  const forMajor = !isGuest && major !== "" && (majorChoice ?? !highSchooler);
  // "Add ... from related fields" (a "Want more?" button) turns this on: "For
  // your major" then also shows the fields next to it. Turning "For your
  // major" off turns this off too
  const [withRelated, setWithRelated] = useState(false);

  // "Who it's for" starts at your level: a high school senior starts on what
  // high schoolers can apply to, a college student on college jobs, so nobody
  // starts on a list of jobs they can't get. Your level is what you picked on
  // your profile ("Where are you in school?": the welcome guide, My info,
  // or LevelPrompt above). Before you pick, it's a guess from your school's
  // name. levelChoice is null until you pick a filter yourself; picking
  // "Anyone" shows everything.
  // A link can pick it too: "/discovery?level=high-school" (or "college"), like
  // the About page's "Browse high school opportunities", or one a counselor
  // shares. It's read once, when the page opens, for guests and students alike.
  // Anything else after "level=" is ignored
  const [levelChoice, setLevelChoice] = useState(() => {
    const fromLink = searchParams.get("level");
    return fromLink === "high-school" || fromLink === "college" ? fromLink : null;
  });
  const school = profile.data.school.trim();
  // The guess: only when the name says which it is. "Worcester Academy" or
  // "Boston Latin School" could be either, so those start on "Anyone".
  // (Best fit in backend/src/fit.ts guesses "college" for those instead, since
  // it has to pick one; both use your own pick once you've made it)
  const guessedLevel = /high school|\bhs\b/i.test(school)
    ? "high-school"
    : /universit|college|institute|polytechnic/i.test(school)
      ? "college"
      : "";
  const profileLevel = profile.data.level || guessedLevel;
  // the filters as they show on screen, with that level in them. Only the filters
  // you can see count: high schoolers get their own four (see FilterBar) instead
  // of Posted, Deadline, Paid only, and the experience box, and college students
  // don't get those four. Without this, someone who ticked "Paid only" and then
  // said "High school" would keep sending it, with no box left to untick it.
  // Employers and admins start on "Anyone" (every level), never on a level from
  // an old student profile their account may still hold
  const shownFilters = {
    ...filters,
    level: levelChoice ?? (browsingAs ? "" : profileLevel),
    ...(highSchooler
      ? { posted: "", paidOnly: false, hideExperience: false, deadline: filters.deadline === "soon" ? "soon" : "" }
      : { freeOrPaid: false, nearMe: false, myGrade: false }),
  };

  // ----- High school or college first -----
  // Nothing on this page loads until we know whether you're in high school or
  // college ("Where are you in school?", see LevelPrompt), so nobody starts on
  // a list of jobs they can't get:
  //   a student   the level saved on your profile (the welcome guide, My info,
  //               or LevelPrompt). A guess from your school's name doesn't count
  //   a guest     a link that says which ("?level=high-school", like the About
  //               page's or a counselor's), or the buttons in LevelPrompt
  //   an employer or admin   never asked (they aren't in school): they see every
  //               level at once, and can still use "Who it's for" as a filter
  // Once it's known, "Who it's for" can still show "Anyone".
  // While we don't know yet what kind of account this is (waitingForRole above),
  // nothing loads either
  const levelPicked = waitingForRole
    ? false
    : browsingAs
      ? true
      : isGuest
        ? levelChoice !== null || arrivedFromListing
        : profile.data.level === "high-school" || profile.data.level === "college";
  // A guest's pick: that list, and the address says so (?level=...), so Back and
  // reloading keep it without saving anything. replace: true changes the
  // address in place instead of adding a step to the Back button
  function pickGuestLevel(level) {
    setLevelChoice(level);
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.set("level", level);
        return next;
      },
      { replace: true },
    );
  }

  // ----- High schoolers: cards grouped by kind (step 5, see KindGroups) -----
  // true for a high schooler, or a guest on the high school list (like a
  // counselor's ?level=high-school link)
  const highSchoolLayout = highSchooler || (isGuest && shownFilters.level === "high-school");
  // "One list" (next to the tabs): true when you picked the table instead of
  // the groups. A link to one job ("?job=...") starts on the table, so its row
  // can open the job's pop-up
  const [listChoice, setListChoice] = useState(() => searchParams.has("job"));
  // The groups show on the All tab, unless you picked "One list"
  const groupedView = highSchoolLayout && picked === "All" && !listChoice;

  // Everything above, written for the backend, with the list it's for (see
  // fetchPage): yours (queryFor), or the public one for guests (guestQueryFor)
  const query = isGuest
    ? "/jobs?" + guestQueryFor({ search, picked, filters: shownFilters })
    : "/jobs/for-me?" + queryFor({ search, picked, sortBy, filters: shownFilters, forMajor, withRelated, hidden, addedSince: onlyNew ? since : null });
  // The same for each of the high schoolers' groups (KindGroups): everything
  // above, with that group's tab picked instead
  const groupQueries = groupKinds.map((kind) =>
    isGuest
      ? "/jobs?" + guestQueryFor({ search, picked: kind.tab, filters: shownFilters })
      : "/jobs/for-me?" + queryFor({ search, picked: kind.tab, sortBy, filters: shownFilters, forMajor, withRelated, hidden, addedSince: onlyNew ? since : null }),
  );

  // What the backend sent: { query (which filters it's for), list, total, more,
  // page }. null until the first answer arrives
  const [results, setResults] = useState(null);
  // true if getting the jobs failed, so the list can show "Try again"
  const [loadError, setLoadError] = useState(false);
  // Counts "Try again" and Refresh presses. Changing it makes the useEffect
  // below run again (it's in the [ ] list at the end).
  const [tries, setTries] = useState(0);
  // The page on its way after Previous or Next (2, 3, ...), or 0 when none is
  const [pageLoading, setPageLoading] = useState(0);
  // Why the last Previous or Next didn't work ("" when it did)
  const [pageProblem, setPageProblem] = useState("");
  // What screen readers hear after Previous or Next: "Loading page 2...", then
  // "Page 2 of 14" (or the problem). See ResultsSection
  const [pageNote, setPageNote] = useState("");
  // Counts the requests for the list (a new filter, or Previous / Next). Only
  // the newest one's answer is used: one that arrives late (like page 2 of the
  // old filters, after you changed a filter) is dropped, so it can't replace the
  // newer list. A ref, because changing it doesn't need to redraw the page
  const listRequest = useRef(0);
  // Everything due in the next 2 weeks, for the summary box: { count, first },
  // or { count: null } if it couldn't be loaded
  const [dueSoon, setDueSoon] = useState(null);
  // Refresh: true while it's checking, and what it says after
  const [refreshing, setRefreshing] = useState(false);
  const [refreshMessage, setRefreshMessage] = useState("");

  // Asks the backend for the first page whenever the filters change (and
  // after each "Try again" or Refresh). It waits 0.3 seconds first, so typing a
  // word in a box is one request, not one per letter. The old list stays on
  // screen until the new one arrives
  useEffect(() => {
    // Not until high school or college is picked (see levelPicked)
    if (!levelPicked) return;
    // If the filters change again (or you leave) before the answer arrives,
    // "ignore" becomes true (in the cleanup at the bottom), so an old answer
    // never replaces a newer one
    let ignore = false;
    const timer = setTimeout(() => {
      // This request's number (see listRequest above)
      const thisRequest = ++listRequest.current;
      fetchPage(query, 1)
        .then((page) => {
          if (!ignore && listRequest.current === thisRequest) {
            setResults({ query: query, ...page, page: 1 });
            setLoadError(false);
            // a new list starts on page 1, so an old page's loading rows,
            // problem, and note don't apply anymore
            setPageLoading(0);
            setPageProblem("");
            setPageNote("");
          }
        })
        .catch((error) => {
          // The real reason goes to the console (F12); the page shows a simple message
          console.error("Loading jobs failed:", error);
          if (!ignore && listRequest.current === thisRequest) {
            setLoadError(true);
            setPageLoading(0);
          }
        });
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [query, tries, levelPicked]);

  // The jobs due in the next 2 weeks, for the summary box. Same filters as the
  // list (your major, search, tab, ...), but only ones due soon, soonest first,
  // so it agrees with "Match your filters" next to it. (It used to count every
  // job on the site, so a CS major's "First up" could be any field's job)
  // (Not for guests: the box isn't shown to them, and the public list can't
  // pick the jobs due soon)
  // (With "Show only these" on, only the new ones count, like the list)
  const dueSoonQuery = "/jobs/for-me?" + queryFor({ search, picked, sortBy: "deadline", filters: { ...shownFilters, deadline: "soon" }, forMajor, withRelated, hidden, addedSince: onlyNew ? since : null });
  useEffect(() => {
    if (isGuest || !levelPicked) return;
    let ignore = false;
    // waits 0.3 seconds like the list, so typing a word is one request, not one per letter
    const timer = setTimeout(() => {
      fetchPage(dueSoonQuery, 1)
        .then((page) => {
          if (!ignore) setDueSoon({ count: page.total, first: page.list[0] });
        })
        .catch(() => {
          // The box shows a dash instead of loading forever (see SummaryBoxes)
          if (!ignore) setDueSoon({ count: null });
        });
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [dueSoonQuery, tries, isGuest, levelPicked]);

  // How many jobs that fit your filters are new since your last visit, for the
  // box at the top (NewMatches). Same filters as the list, plus "saved after
  // your last visit" (newest first: the order doesn't matter for counting, and
  // Best fit would have to score every job first). null until it's known, and
  // it stays null for guests and on a first visit (no last visit to count from)
  const [newCount, setNewCount] = useState(null);
  const newQuery = since && !isGuest
    ? "/jobs/for-me?" + queryFor({ search, picked, sortBy: "newest", filters: shownFilters, forMajor, withRelated, hidden, addedSince: since })
    : null;
  useEffect(() => {
    if (!newQuery || !levelPicked) return;
    let ignore = false;
    // waits 0.3 seconds like the list, so typing a word is one request, not one per letter
    const timer = setTimeout(() => {
      fetchPage(newQuery, 1)
        .then((page) => {
          if (!ignore) setNewCount(page.total ?? 0);
        })
        .catch(() => {
          // Couldn't ask: null. The box doesn't show then (it's extra news, not
          // something you need), unless "Show only these" is on or was used:
          // then it says what's going on, and keeps its button (see NewMatches)
          if (!ignore) setNewCount(null);
        });
    }, 300);
    return () => {
      ignore = true;
      clearTimeout(timer);
    };
  }, [newQuery, tries, levelPicked]);

  // true while the list on screen is for older filters
  const updating = results !== null && results.query !== query;

  // Runs when "Try again" is pressed: back to "Loading...", then ask again
  function retry() {
    setResults(null);
    setLoadError(false);
    setTries(tries + 1);
  }

  // Previous and Next: page n of the same list, 50 fresh jobs in place of the
  // ones showing (the backend sorts and filters every job, so each page carries
  // on where the last one stopped).
  // The button you pressed goes away while the page loads (the loading rows
  // take the table's place), so the keyboard focus moves to the list's heading
  // right away instead of getting lost, and the page scrolls back up to the top
  // of the list, so you start the new page at its first job (WCAG).
  // preventScroll: the scrollIntoView line does the scrolling (to the list, not
  // to the hidden heading)
  async function goToPage(n) {
    // This request's number (see listRequest above): if the filters change, or
    // Previous / Next is pressed again, before this answer arrives, it's dropped
    const thisRequest = ++listRequest.current;
    const forQuery = results.query;
    setPageLoading(n);
    setPageProblem("");
    setPageNote("Loading page " + n + "...");
    // The list's heading, in ResultsSection ("?." skips it if it isn't there)
    const heading = document.getElementById("discovery-results-title");
    heading?.focus({ preventScroll: true });
    heading?.closest("section")?.scrollIntoView({ block: "start" });
    try {
      const page = await fetchPage(forQuery, n);
      if (listRequest.current !== thisRequest) return;
      setResults({ query: forQuery, ...page, page: n });
      // "Page 2 of 14", or just "Page 2" for guests (the public list doesn't say how many)
      setPageNote(page.total === null ? "Page " + n : "Page " + n + " of " + Math.max(1, Math.ceil(page.total / pageSize)));
    } catch (error) {
      // The real reason goes to the console (F12). The page you were on stays,
      // and the words under it say what happened
      console.error("Loading page " + n + " failed:", error);
      if (listRequest.current !== thisRequest) return;
      const problem = "Couldn't load page " + n + ". Check your connection, then try again.";
      setPageProblem(problem);
      setPageNote(problem);
    }
    setPageLoading(0);
  }

  // Changes one filter
  function changeFilter(name, value) {
    // "Who it's for" is kept on its own (see levelChoice above)
    if (name === "level") setLevelChoice(value);
    else setFilters({ ...filters, [name]: value });
  }

  // The "For your major" button: on or off (off also drops the related fields)
  function chooseMajor(on) {
    setMajorChoice(on);
    if (!on) setWithRelated(false);
  }

  // A "Want more?" button (MoreSuggestions): changes the filters to what it said
  function pickSuggestion(suggestion) {
    if (suggestion.kind === "wider") changeFilter("within", String(suggestion.within));
    // remote jobs aren't in a city, so the city comes out
    if (suggestion.kind === "remote") setFilters({ ...filters, location: "", setting: "remote" });
    if (suggestion.kind === "related") setWithRelated(true);
  }

  // "Clear filters" (and "Show all opportunities"): the search, the tab, and
  // every filter back to the start. "For your major" turns off (it's a filter
  // too), and so does "Show only these" (the new ones); your hidden companies stay hidden
  function clearFilters() {
    setSearch("");
    setPicked("All");
    setFilters(noFilters);
    setLevelChoice("");
    setMajorChoice(false);
    setWithRelated(false);
    setOnlyNew(false);
  }
  // (A major the backend skipped doesn't count: it isn't filtering anything, see FilterBar)
  const filtersInUse = JSON.stringify(shownFilters) !== JSON.stringify(noFilters) || search.trim() !== "" || picked !== "All"
    || (forMajor && results?.majorIgnored !== true) || onlyNew;

  // "Hide jobs from Acme" (in a job's pop-up), and "Show again" (under More filters)
  function hideCompany(company) {
    const next = [...hidden.filter((c) => c !== company), company];
    setHidden(next);
    saveHidden(next);
  }
  function unhideCompany(company) {
    const next = hidden.filter((c) => c !== company);
    setHidden(next);
    saveHidden(next);
  }

  // "See all 24 programs" (in the high schoolers' groups): the table, on that
  // kind's tab. The button you pressed goes away with the groups, so the
  // keyboard focus moves to the list's heading once the table is drawn (the
  // useEffect below), instead of dropping to the top of the page (WCAG).
  // focusListNext says "move it next time"; a ref, since it doesn't need a redraw
  const focusListNext = useRef(false);
  function seeAll(tab) {
    focusListNext.current = true;
    setPicked(tab);
  }
  // Runs after the page is drawn with the new tab. preventScroll: the
  // scrollIntoView line does the scrolling (to the list, not to the hidden heading)
  useEffect(() => {
    if (!focusListNext.current) return;
    focusListNext.current = false;
    const heading = document.getElementById("discovery-results-title");
    heading?.focus({ preventScroll: true });
    heading?.closest("section")?.scrollIntoView({ block: "start" });
  }, [picked]);

  // Refresh: asks the server to check the job sites for new listings (at most
  // once every 30 minutes for the whole site), waits for it (checking every 5
  // seconds, for up to 3 minutes), then loads the list again.
  // info.worked is false when the check ran into a problem (a job site or the
  // database didn't answer). Then it says so, instead of "Up to date", which
  // would make students think they're seeing the newest jobs when they aren't
  async function refresh() {
    setRefreshing(true);
    setRefreshMessage("Checking the job sites for new listings. This can take a minute...");
    try {
      const answer = await api("/jobs/refresh", { method: "POST" });
      let info = answer.refresh;
      // When the next check can start, like "3:45 PM"
      const nextTime = () => new Date(info.next_at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
      if (answer.started || info.running) {
        for (let i = 0; i < 36 && info.running; i++) {
          await wait(5000);
          info = (await api("/jobs/refresh")).refresh;
        }
        if (info.running) {
          setRefreshMessage("Still checking. New jobs will show up in a few minutes.");
        } else if (info.worked === false) {
          setRefreshMessage("The check for new listings had a problem, so some new jobs may be missing. Try again after " + nextTime() + ".");
        } else {
          setRefreshMessage("Up to date: the job sites were just checked.");
        }
      } else if (info.worked === false) {
        // Someone checked less than 30 minutes ago, and that check had a problem
        setRefreshMessage("The last check for new listings had a problem, so some new jobs may be missing. Try again after " + nextTime() + ".");
      } else {
        // Someone checked less than 30 minutes ago: the list already has what they found
        setRefreshMessage("Up to date: the job sites were checked recently. You can check again after " + nextTime() + ".");
      }
    } catch (error) {
      setRefreshMessage("Couldn't check the job sites: " + error.message);
    }
    setTries((n) => n + 1);
    setRefreshing(false);
  }

  // The job to open right away, or null if the address has no "?job=".
  // Real job ids are long codes (uuids) like "3f2a...", so it stays as text.
  const openJobId = searchParams.get("job");

  // Runs after that job's pop-up opens: removes "?job=..." from the address.
  // replace: true swaps the address instead of adding a new one, so the
  // browser's Back button still goes back to the page you came from.
  function clearOpenJob() {
    const next = new URLSearchParams(searchParams);
    next.delete("job");
    setSearchParams(next, { replace: true });
  }

  // If the linked job isn't in the list (it's further down, or a filter hides
  // it), get it on its own and show it at the top, so its pop-up can open.
  // It's kept with the filters it came with ({ query, job })
  const [linkedJob, setLinkedJob] = useState(null);
  useEffect(() => {
    if (!openJobId || !results || results.list.some((job) => job.id === openJobId)) return;
    // Only a real job id (a uuid) is asked for. The address can be changed by anyone who
    // sends you a link, and something like "../account/export" would otherwise make your
    // browser call a different part of the API with your login
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(openJobId)) return;
    let ignore = false;
    api("/jobs/" + encodeURIComponent(openJobId))
      .then((body) => {
        if (!ignore && body.job) setLinkedJob({ query: results.query, job: toOpportunity(body.job) });
      })
      .catch(() => {
        // Not found (or no internet): nothing to open
      });
    return () => {
      ignore = true;
    };
  }, [openJobId, results]);
  // (Only on page 1: on the next pages it would be the same job at the top of every page)
  const shownResults =
    results && results.page === 1 && linkedJob && linkedJob.query === results.query && !results.list.some((job) => job.id === linkedJob.job.id)
      ? // extra: 1 says one job was added at the top, so the count under the
        // table ("Showing 1 to 50 of ...") doesn't count it
        { ...results, list: [linkedJob.job, ...results.list], extra: 1 }
      : results;

  // The tracker count: how many items on the tracker have a job behind them
  // (trackerJob), so it matches what the Application tracker page shows.
  // useTrackerItems redraws the page whenever the list changes (a Save, or
  // your account's list arriving), so the number is always up to date.
  // TrackerSync (drawn below, students only) syncs with your account when the page opens
  const trackerItems = useTrackerItems();
  const trackerCount = trackerItems.filter((item) => trackerJob(item)).length;

  // The table of opportunities. It's made here once, because it shows in two
  // places: under the filters (most of the time), or inside KindGroups, which
  // shows it instead of the groups when all three are empty
  const resultsSection = (
    <ResultsSection
      results={shownResults}
      loadError={loadError}
      retry={retry}
      updating={updating}
      // guests' list is always newest first (the table's name says how it's sorted)
      sortBy={isGuest ? "newest" : sortBy}
      showAll={clearFilters}
      onSuggestion={pickSuggestion}
      goToPage={goToPage}
      pageLoading={pageLoading}
      pageProblem={pageProblem}
      pageNote={pageNote}
      openJobId={openJobId}
      onOpened={clearOpenJob}
      onHide={hideCompany}
      isGuest={isGuest}
      readOnly={browsingAs !== null}
    />
  );

  return (
    <>
      <title>Opportunities | ScoutSearch</title>
      {/* Syncs your Application tracker (see TrackerSync): students only, and
          not before we know it's a student (waitingForRole) */}
      {!isGuest && !waitingForRole && <TrackerSync />}
      {/* Guests get the simple bar with Log in and Sign up (GuestBar);
          every logged-in account gets the site's NavBar (employers and admins
          already have an account, so no Sign up for them) */}
      {!loggedInAccount ? <GuestBar /> : <NavBar />}
      {/* One column, like a dashboard: the title and search, the summary
          boxes, the tabs and Sort, the filters, then the table.
          The parts that need an account are left out for guests (see "Guests"
          near the top of this file) */}
      <main className="discovery-page">
        {/* The high school line: from your profile, or for a guest, from
            "Who it's for" (like a counselor's ?level=high-school link) */}
        <DiscoveryHeader
          search={search}
          setSearch={setSearch}
          forHighSchool={(isGuest ? shownFilters.level : profileLevel) === "high-school"}
          isGuest={isGuest}
          browsingAs={browsingAs}
          showSearch={levelPicked}
        />
        {/* "Where are you in school?": until it's known, nothing below shows or
            loads (see levelPicked and LevelPrompt).
            While we don't know yet what kind of account this is (waitingForRole),
            only "Loading..." shows instead: the question is only for students.
            (It uses LevelPrompt's message style, so it needs no new styles) */}
        {waitingForRole ? (
          <p className="discovery-level-message" role="status">
            Loading...
          </p>
        ) : (
          <LevelPrompt profile={profile} isGuest={isGuest} picked={levelPicked} onGuestPick={pickGuestLevel} />
        )}
        {levelPicked && (
          <>
            {/* "3 new matches since your last visit", with "Show only these" (see NewMatches) */}
            {!isGuest && (
              <NewMatches count={newCount} since={since} onlyNew={onlyNew} setOnlyNew={chooseOnlyNew} keepShowing={usedOnlyNew} />
            )}
            {/* "Picked for you": 3 cards picked from your profile. Guests only see
                it on the high school list, as a link to sign up (see PickedForYou).
                Employers and admins never see it (!browsingAs): no sign-up link for them */}
            <PickedForYou
              isGuest={isGuest}
              forGuests={isGuest && !browsingAs && shownFilters.level === "high-school"}
              level={profile.data.level}
              hasMajor={major !== ""}
              skillCount={profile.data.skills.length}
              hidden={hidden}
              onHide={hideCompany}
              tries={tries}
            />
            {!isGuest && (
              <>
                {/* "Search the web" (only once something is typed in the search bar) */}
                <WebSearch search={search} onFound={() => setTries((count) => count + 1)} onHide={hideCompany} hidden={hidden} />
                {/* (loading only while it's still coming: if it couldn't be loaded,
                    the box shows a dash instead, see SummaryBoxes) */}
                <SummaryBoxes total={results?.total ?? null} dueSoon={dueSoon} trackerCount={trackerCount} loading={results === null && !loadError} />
              </>
            )}

            {/* The tabs on the left; Sort and Refresh on the right (not for guests:
                the public list is always newest first, and Refresh has a daily limit) */}
            <div className="discovery-toolbar">
              <TypeTabs picked={picked} setPicked={setPicked} />
              {/* "By kind" or "One list": high schoolers (and guests on the high
                  school list), on the All tab only (the other tabs are one kind already) */}
              {highSchoolLayout && picked === "All" && <ViewSwitch oneList={listChoice} setOneList={setListChoice} />}

              {!isGuest && (
                <div className="discovery-refresh">
                  {/* The Sort menu. value is what's chosen right now; onChange
                      runs when you pick another one. The backend sorts every job */}
                  <div className="discovery-sort">
                    <label htmlFor="discovery-sort-select">Sort by</label>
                    <select
                      id="discovery-sort-select"
                      className="discovery-sort-select"
                      value={sortBy}
                      onChange={(event) => setSortBy(event.target.value)}
                    >
                      <option value="newest">Newest</option>
                      <option value="fit">Best fit for you</option>
                      <option value="deadline">Deadline (soonest)</option>
                      <option value="company">Company (A to Z)</option>
                    </select>
                  </div>
                  {/* Refresh: checks the job sites for new listings (see refresh above) */}
                  <button type="button" className="discovery-outline-button" onClick={refresh} disabled={refreshing}>
                    {refreshing ? "Checking..." : "Refresh"}
                  </button>
                </div>
              )}
            </div>
            {/* What Refresh found. role="status" reads it out (WCAG) */}
            {!isGuest && (
              <p className="discovery-refresh-message" role="status">
                {refreshMessage}
              </p>
            )}

            <FilterBar
              filters={shownFilters}
              change={changeFilter}
              major={major}
              // true when the backend couldn't use your major (see fetchPage). Read from
              // the last answer, so it's false until the first one arrives
              majorIgnored={results?.majorIgnored === true}
              forMajor={forMajor}
              setForMajor={chooseMajor}
              withRelated={withRelated}
              // where "City or state" was found, or undefined while the answer for it is on its way
              near={results && !updating ? results.near : undefined}
              // the last city the box was found as, for showing the Distance menu
              nearCity={results?.near?.city ?? ""}
              hidden={hidden}
              unhide={unhideCompany}
              inUse={filtersInUse}
              clear={clearFilters}
              isGuest={isGuest}
              // how many "Hide jobs that ask for experience" left out (null while new filters load)
              hiddenForExperience={results && !updating ? results.hiddenForExperience : null}
              // the high schoolers' filters (step 5)
              highSchooler={highSchooler}
              isUndecided={isUndecided}
              grade={results?.grade ?? null}
              // the city on your profile "Near me" uses: null if none, undefined until the first answer
              nearMe={results ? results.nearMe : undefined}
              gradeIgnored={results?.gradeIgnored === true}
            />

            {/* The high schoolers' groups (see KindGroups), or the table */}
            {groupedView ? (
              <KindGroups
                queries={groupQueries}
                tries={tries}
                isGuest={isGuest}
                readOnly={browsingAs !== null}
                hidden={hidden}
                onHide={hideCompany}
                onSeeAll={seeAll}
                onRetry={() => setTries((count) => count + 1)}
                fallback={resultsSection}
              />
            ) : (
              resultsSection
            )}

            {/* The tip is about Best fit and your profile, so it's only for students */}
            {!isGuest && <ProfileTip />}
          </>
        )}
      </main>
    </>
  );
}

// Discovery is what App.jsx shows: DiscoveryPage, started fresh for each account.
// Opportunities is open to guests, so it can stay open while you log out in
// another tab (it turns into the guest page) and someone else logs in. Some
// things are worked out once, when the page opens: your last visit ("new since
// your last visit") and your hidden companies. Without this, the next person
// would get yours. key tells React "a different key is a different page": it
// throws the old one away and starts a new one, with the new account's things
function Discovery() {
  const account = useLoggedInId();
  return <DiscoveryPage key={account ?? "guest"} />;
}

// "export default" lets App.jsx import this page.
export default Discovery;

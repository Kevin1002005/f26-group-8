// legal.js holds the facts the Privacy Policy, Cookie Policy, and Terms of Service are
// built from (pages/DataPolicy.jsx, StoragePolicy.jsx, TermsOfService.jsx), in one place,
// so changing a fact here changes it on every page.
//
// Everything here was checked against the code on 2026-11-16 (and the employer parts against
// the employer-portal plan on 2026-12-05). If the site starts using a new service or saves
// something new in the browser, add it here (and bump policyVersion).
//
// null means "not decided yet": the pages show it as a highlighted [To fill in: ...]
// placeholder. Fill these in, and have the pages checked by someone who knows the law,
// before relying on them.

export const legal = {
  // Bump this (to today's date) whenever a policy really changes
  // (2026-11-17: "Search the web" on Opportunities sends the search words to Google's Gemini)
  // (2026-11-22: the Feed, Network, Messages, and public profiles were taken out, and the
  // Feed's posts, comments, likes, and follows deleted)
  // (2026-11-29: back to everyone 13 and older, with no age check: the 18+ check from
  // 2026-11-28 was taken out. And "resumes": you can keep up to 5)
  // (2026-12-05: employer accounts. Organizations can sign up as an employer (18 or older) and
  // fill in a company profile; a person at ScoutSearch checks every employer and every listing
  // before students see it. Added: the rules for employers and their listings, what an employer
  // account gives us and who sees it, safety tips for students, and the browser's copy of which
  // kind of account you have. Employers still never see anything about students)
  // This revision also describes weekly Apply press totals and unsaved listing drafts.
  // (2026-12-06: logging in is Google only ("Continue with Google"): no email-and-password
  // sign up or log in, no "Forgot your password?", and no password to change in Settings. The
  // account section now says Google gives us your email, name, and picture, and that older
  // email accounts' passwords stay hashed at Supabase)
  policyVersion: "2026-12-06",
  // The day the policies take effect, like "November 20, 2026"
  effectiveDate: "December 6, 2026",
  // Who runs ScoutSearch and is responsible for the data: a person, a student team, or an
  // organization (for example, whether it's Oasis @ Northeastern or the team members)
  operator: "the ScoutSearch team, a student team formed in Oasis at Northeastern University",
  // Where to send privacy questions and requests (an inbox someone actually reads)
  privacyEmail: "liu.kevin1205@gmail.com",
  // The team's contact email: where employers and students can reach the team about accounts,
  // reviews, and listings. Read it as legal.teamEmail: the About page's footer does, and the
  // employer pages and the admin page's "Email this employer" button will too.
  // It's empty ("") until Kevin picks one, and while it's empty NO page shows an email: each
  // page checks it first, like {legal.teamEmail && ...}. Fill it in before inviting employers.
  // (It's "" and not null on purpose: null would turn on the legal pages' "Draft" note)
  teamEmail: "",
  // Which place's laws the Terms follow, like "the Commonwealth of Massachusetts"
  governingLaw: "the Commonwealth of Massachusetts",
  // How soon privacy requests get an answer, like "30 days" (some laws set a deadline)
  requestResponseTime: "30 days",
  // The youngest age allowed to make an account (COPPA covers children under 13)
  minimumAge: 13,
};

// The outside services that handle people's data, and what each one gets.
// "region" is where their servers keep the data: check each dashboard
export const services = [
  {
    name: "Supabase",
    what: "Accounts and logins (your email, name, and picture from Google, and for accounts made before Google-only log in, a scrambled \"hash\" of the password), and the database with your Application tracker, resumes, and profile (for an employer account: the company profile and listings).",
    region: "the United States (US East, North Virginia)", // Supabase -> Project Settings -> General -> Region
    link: "https://supabase.com/privacy",
  },
  {
    name: "Vercel",
    what: "Hosts the website. Like every web host, it receives each page request (your IP address, browser, and the page) and keeps short-term logs.",
    region: "the United States, with pages delivered from Vercel's servers around the world",
    link: "https://vercel.com/legal/privacy-policy",
  },
  {
    name: "Render",
    what: "Hosts our backend (the server the website talks to). It receives each request the site makes for you (your IP address and browser) and keeps short-term logs.",
    region: "the United States (US West, Oregon)", // Render -> the service -> Settings -> Region
    link: "https://render.com/privacy",
  },
  {
    name: "Google",
    what: "Only if you choose \"Continue with Google\": Google confirms who you are and tells Supabase your name, email, and profile picture.",
    region: "Google's servers worldwide",
    link: "https://policies.google.com/privacy",
  },
  {
    // backend/src/web-search.ts: only the search words are sent, on the free Gemini key.
    // backend/src/ai-tags.ts: the words of OPEN (approved) listings, employer ones included
    name: "Google (Gemini AI)",
    what: "Only if you press \"Search the web\" on Opportunities: the words in the search bar, so it can look for matching postings. Not your profile, resume, name, or email. On the free Gemini service we use, Google may use those words to improve its products, and its reviewers may read them. If you're an employer: once a listing you posted is approved, its words (like its title, company name, and description) are sent too, to tag which majors and skills it fits, the same as every public job post, under the same free-service terms. Not your contact details.",
    region: "Google's servers worldwide",
    link: "https://ai.google.dev/gemini-api/terms",
    // the page above is the Gemini API's terms (they say how Google uses what's sent on the free
    // service), not a privacy policy, so the link says that instead of "...'s privacy policy"
    linkText: "Gemini API terms, which say how Google uses what's sent",
  },
];

// Everything the site saves in your browser, described by what it does (the public Cookie
// Policy doesn't list the internal names: it doesn't need them). ScoutSearch sets NO cookies:
// these are kept in the browser's storage, which only this site can read, and which is never
// sent anywhere by itself. Each is needed for something you asked the site to do.
// For the team, the real items behind each row (checked 2026-11-16):
//   login            Supabase's session and its one-time login code; scoutsearch-logged-in
//   kind of account  scoutsearch-account:<id> (data/my-account.js, 2026-12-05): the account's role,
//                    company name, and verification state, so pages know which menu to show
//                    (cleared at Log out, like the copies below)
//   profile, tracker, resumes  scoutsearch-profile:<id>, scoutsearch-applications(-outbox, -server-ids):<id>,
//                    scoutsearch-resumes(-unsent, -base):<id> (before 2026-11-29: scoutsearch-resume, moved over once)
//   settings         scoutsearch-settings, scoutsearch-theme
//   hidden companies scoutsearch-hidden-companies:<id> (cleared at Log out, like the copies above:
//                    forgetAccountCopies in login-status.js removes every scoutsearch-...:<id>)
//   logo             logo-intro-played (sessionStorage)
// If the site starts saving something new, add it to a row here (or a new row).
//   category   "Strictly necessary" (logging in) or "Functional" (a feature you use)
export const browserStorage = [
  {
    name: "Your login",
    category: "Strictly necessary",
    purpose: "Keeps you logged in, and remembers which account that is. Supabase, our login service, manages it.",
    lasts: "Until you log out.",
  },
  {
    name: "A one-time login code",
    category: "Strictly necessary",
    purpose: "Makes logging in with Google or with an email link safe.",
    lasts: "Until that login finishes.",
  },
  {
    // scoutsearch-account:<id> (see the list above)
    name: "Which kind of account you have",
    category: "Functional",
    purpose: "Whether you're logged in as a student, an employer, or an admin, and for an employer, the company name and whether it's been verified, so each page shows the right menu. Kept separately for each account.",
    lasts: "Until you log out, delete your account, or clear this site's data.",
  },
  {
    name: "Copies of your profile, tracker, and resumes",
    category: "Functional",
    purpose: "So they open right away and keep working offline, plus any changes not sent to your account yet. Kept separately for each account, so on a shared computer the next person can't see yours.",
    lasts: "Until you log out, delete your account, or clear this site's data. Your account keeps them, so they come back when you log in again. (Changes made offline that haven't reached your account yet stay until they're sent, the next time you log in here.)",
  },
  {
    // scoutsearch-employer-listing-draft:<listing or new>:<account>
    name: "Unsaved listing changes",
    category: "Functional",
    purpose: "Restores unsaved changes if you reload the same tab while editing a listing. Each draft is kept separately for its account.",
    lasts: "Until you save or clear the draft, log out, delete your account, or close the tab.",
  },
  {
    name: "Your settings",
    category: "Functional",
    purpose: "Your choices on the Settings page (colors, light or dark, text size, accessibility).",
    lasts: "Until you change them or clear this site's data.",
  },
  {
    name: "Companies you hide",
    category: "Functional",
    purpose: "The companies you hide on Opportunities, so their jobs stay out of your list. Kept separately for each account, and only in this browser: your account doesn't keep them.",
    lasts: "Until you log out, delete your account, or clear this site's data. After that, their jobs show again until you hide them again.",
  },
  {
    name: "The logo animation",
    category: "Functional",
    purpose: "Plays the logo animation only once per visit.",
    lasts: "Until you close the tab.",
  },
];

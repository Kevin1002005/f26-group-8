// The admin page's routes, under /api/admin (see app.ts). Every route here needs a login
// (authenticateToken) AND an admin account (requireRole('admin')), checked once for the whole router
// below. Hiding the Review link on the website is never the protection: these checks are.
// So no route in this file ever asks "is this an admin?" again, and no other file has admin-only
// branches for these actions (one place decides each action: the team's decision C7).
//
// Package P4 (2026-12-05) is the "Companies" part of the admin page: checking that an employer's
// organization is real before it can post. Package P7 (2026-12-05) is the "Listings" part: reading
// each employer listing before students can see it. The Reports routes are mounted below.
//
// ===== Companies (P4) =====
//   GET  /api/admin/employers?status=awaiting|verified|rejected|suspended
//        the employer accounts in that state (leave status out for every employer)
//        -> { employers: [employer, ...] }
//        "awaiting" (and "every employer") comes oldest request first, so the one waiting longest is
//        at the top; the others come newest decision first
//   POST /api/admin/employers/:id/status   body { status: 'verified' | 'rejected' | 'suspended', note, company_version }
//        sets an employer account's state -> { employer, hidden }
//        note: the reason the employer sees. Required (at most 500 letters), except when verifying.
//        company_version: required when verifying: the employer's company_version from the list the
//          admin read. If the company profile changed since (the employer edited it while the admin
//          was checking it), nothing changes and the answer is 409: an admin only ever verifies the
//          version they actually looked at (the security review, finding 6)
//        hidden: how many of their listings were taken down (0 when verifying)
//
// employer = {
//   id,
//   login_email      the email on their login (profiles.email). Supabase only gives out a login token
//                    for a CONFIRMED email, so this is the email admins check against (decision D12)
//   company_name, employer_status, employer_note (the reason the employer sees),
//   requested_at     when they last asked to be an employer
//   reviewed_at      when an admin last set their state
//   company          { website, industry, description, company_size, headquarters, contact_name,
//                      business_email, contact_phone, attested_at } (null where nothing is filled in).
//                    business_email was typed by the employer and NOTHING checks it: the admin page
//                    labels it "not checked", and no flag ever uses it (decision D12)
//   company_version  goes up by one every time the company profile (or the company name) changes;
//                    0 when there's no company profile yet. Send it back when verifying (see above)
//   job_counts       { draft, pending, open, paused, closed, rejected }: how many listings in each status
//   flags            plain sentences for the admin: things to check by hand before verifying (a flag
//                    is never a "no" by itself: decision C2). [] when nothing stands out
// }
//
// What each new state does (set_employer_status in backend/sql/employer-portal.sql does all of it,
// in one go, and writes an admin_actions row saying who did it and when):
//   verified    they may manage their own listings. Verifying never opens a listing: each one still
//               needs an admin's OK (decision D1). Verifying a rejected or suspended account is how it
//               gets restored, and that reopens nothing either (decision D8)
//   rejected    "needs changes": read-only, with the note as the reason; they may fix the company
//               profile and ask again. Their listings that students can reach, and the ones waiting
//               for review, are taken down
//   suspended   read-only, can't ask again, every listing taken down (decision D8)
// Taking a listing down turns it into 'rejected' (404 by link) and clears its link from students'
// trackers, matched by the listing's id only (never by the link itself, so an imported job with the
// same link keeps it).
//
// ===== Listings (P7) =====
// Only listings employers posted here (source 'employer'). Imported jobs (from job boards) never
// show up in these routes, and the actions answer 404 for them: they aren't reviewed by anyone.
//   GET    /api/admin/jobs?status=pending|open|paused|closed|rejected|reported
//          the employer listings in that status (leave it out for pending) -> { jobs: [listing, ...] }
//          pending ("waiting for review") is the queue: the one sent longest ago first.
//          reported: listings with reports nobody has dealt with yet, whatever their status (the most
//          reports first). The others: the newest review first
//   POST   /api/admin/jobs/:id/approve   body { version }
//          puts a waiting listing live -> { job } (the listing as it is now, or null if reading it
//          back failed). version: the listing's version from the list the admin read. If the
//          employer changed it since, or it isn't waiting anymore, nothing changes (409): an
//          approval only ever covers words the admin read (decision D7)
//   POST   /api/admin/jobs/:id/reject    body { note }
//          "needs changes", with a note the employer sees (required, at most 500 letters) -> { job }.
//          Works on a waiting listing, and on a live, paused or closed one: that's a takedown
//          (students stop seeing it, and its link comes off their trackers)
//   DELETE /api/admin/jobs/:id
//          deletes any employer listing for good -> 204. Students' tracker cards stay, without the
//          link (a database trigger, employer-portal.sql step 8c)
//   PATCH /api/admin/jobs/:id    body { version, fields }
//          edits the listing in its current status -> { job }.
//
// listing = every listing column the admin needs (ADMIN_JOB_COLUMNS below: what students see, every
// field the employer can fill in, and the review columns), plus:
//   employer               { id, company_name, employer_status, login_email (CONFIRMED), website }
//   open_reports           how many reports on it nobody has dealt with yet
//   edited_since_approval  true when it was approved once and changed since (version <> approved_version)
//   changed_fields         which fields changed since the last approval (listing-flags.ts), like
//                          ['description', 'apply_url']. [] when it was never approved, or before the
//                          database has the approved_copy column (then nothing to compare with)
//   flags                  plain sentences: things to check by hand before approving
//                          (listing-flags.ts; never a "no" by itself). [] when nothing stands out
//
// Every action here forgets Opportunities' kept copy of the open jobs (forgetOpenJobs), so students
// see the change on their next request, and is written down in admin_actions (who, what, when):
// The database writes each audit row in the same transaction as the action.
//
// Errors: 400 { error, field } names what's wrong; 401 not logged in; 403 not an admin, or trying to
// review your own account or listing; 404 not an employer / not an employer listing (or not even an
// id); 409 { error, reason } nothing changed because:
//   reason 'changed'     it changed while the admin was reading it (or isn't in a status the action
//                        works on anymore): reload and read it again
//   reason 'unverified'  approving a listing whose company isn't verified
//   reason 'busy'        something else changed the same row at the same moment (the database
//                        stopped one of the two, 40P01): just try again
// 500 { error: 'Database error' } (the real reason goes to our terminal only).
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken, requireRole } from './middleware.js';
import { forgetOpenJobs } from './jobs.js';
import { brokenText, letters, listingReadyProblem, oneLine, readListingFields } from './listing-rules.js';
import reportsAdminRouter from './reports-admin.js';
import {
  FREE_EMAIL_DOMAINS, changedFields, emailDomain, hiddenName, listingFlags, sameNameKey, sameSite, websiteDomain,
} from './listing-flags.js';

const router = express.Router();

// every route in this file: logged in, and an admin account (401 / 403 otherwise)
router.use(authenticateToken, requireRole('admin'));
router.use('/reports', reportsAdminRouter);


// ---------- the lists the routes check against ----------

// the four states an employer account can be in (profiles.employer_status, employer-portal.sql step 1)
const EMPLOYER_STATUSES = ['awaiting', 'verified', 'rejected', 'suspended'];
// the ones an admin can set here ('awaiting' is only set by the employer asking again)
const ADMIN_STATUSES = ['verified', 'rejected', 'suspended'];
// a listing's statuses (jobs.status), in the order the admin page shows the counts
const JOB_STATUSES = ['draft', 'pending', 'open', 'paused', 'closed', 'rejected'] as const;
type JobCounts = Record<(typeof JOB_STATUSES)[number], number>;
// what the Listings filter can ask for: a status (never 'draft': only its employer has seen a draft,
// so there's nothing to review), or 'reported'
const LISTING_FILTERS = ['pending', 'open', 'paused', 'closed', 'rejected', 'reported'];
// the longest note (letters), the same as the checks on profiles.employer_note and jobs.review_note
const MOST_NOTE_LETTERS = 500;
// what an id looks like (a uuid). Anything else can't be an employer or a listing, so it's a 404, and
// it never reaches the database (which would answer with an error about the uuid's shape instead)
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// the profiles columns this file reads about an employer account
const ACCOUNT_COLUMNS = 'id, email, company_name, employer_status, employer_note, employer_requested_at, employer_reviewed_at';
// the company profile's columns (employer_profiles, employer-portal.sql step 2). employer_id says
// whose row it is, and version how many times it changed (see company_version at the top);
// created_at and updated_at stay out (the page doesn't need them)
const COMPANY_FIELDS = ['website', 'industry', 'description', 'company_size', 'headquarters', 'contact_name', 'business_email', 'contact_phone', 'attested_at'];
const COMPANY_COLUMNS = 'employer_id, version, ' + COMPANY_FIELDS.join(', ');

// The listing columns the admin page gets (the listing API spec, docs/employer-portal/23: the
// employer's columns plus posted_by, reviewed_at and reviewed_by). Written out in full on purpose,
// like PUBLIC_JOB_COLUMNS in jobs.ts, so a change to another list can't change this one. Only this
// file uses it: students never get posted_by or the review columns (decision D18)
const ADMIN_JOB_COLUMNS =
  // what students see (jobs.ts's PUBLIC_JOB_COLUMNS)
  'id, title, organization, type, level, location, setting, paid, pay_text, deadline, description, requirements, ' +
  'apply_url, created_at, posted_at, source, status, ' +
  // every field an employer can fill in (decision D16, employer-portal.sql step 3)
  'department, responsibilities, skills, employment_type, start_date, end_date, pay_min, pay_max, pay_period, ' +
  'benefits, coop_term, duration_weeks, eligible_majors, eligible_years, min_age, min_experience_years, schedule, ' +
  'apply_instructions, required_documents, ' +
  // review (step 4), and who posted it
  'version, approved_version, submitted_at, edited_at, approved_at, review_note, posted_by, reviewed_at, reviewed_by';
// approved_copy: the fields as the admin last approved them (a jsonb column the database engineer is
// adding to employer-portal.sql), for changed_fields. Asked for separately, so the list still works
// on a database where that part of the .sql file hasn't been run yet (see readListingRows)
const WITH_APPROVED_COPY = ADMIN_JOB_COLUMNS + ', approved_copy';

// alphabets with letters that look like Latin ones (Cyrillic "а" and Latin "a" look the same). A name
// that mixes two of them is an old trick to look like another organization ("Gооgle" with Cyrillic o's)
const LOOK_ALIKE_ALPHABETS: [string, RegExp][] = [
  ['Latin', /\p{Script=Latin}/u],
  ['Cyrillic', /\p{Script=Cyrillic}/u],
  ['Greek', /\p{Script=Greek}/u],
  ['Armenian', /\p{Script=Armenian}/u],
  ['Cherokee', /\p{Script=Cherokee}/u],
];

// what the 409s say (see the top of this file). Each one has a reason, so the admin page can tell
// them apart without reading the words
const BUSY = { error: 'Something else changed this at the same moment. Try again.', reason: 'busy' };


// ---------- reading from the database ----------

// Supabase sends at most 1000 rows per question. Lists that could ever be longer than that (every
// employer, every listing of theirs) are read 1000 at a time, until a page comes back short.
// ask(from, to) makes the question for rows from..to. Gives back every row, or null if the database
// failed (the real reason is printed here). (At most 50 pages: a safety stop, like openJobs in jobs.ts)
const PAGE = 1000;
type Answer = PromiseLike<{ data: unknown[] | null; error: unknown }>;
async function readAll<Row>(what: string, ask: (from: number, to: number) => Answer): Promise<Row[] | null> {
  const rows: Row[] = [];
  for (let from = 0; from < 50 * PAGE; from += PAGE) {
    const { data, error } = await ask(from, from + PAGE - 1);
    if (error || !data) {
      console.error(`admin: reading ${what} failed:`, error ?? 'no data');
      return null;
    }
    rows.push(...(data as Row[]));
    if (data.length < PAGE) break;
  }
  return rows;
}

// .in('employer_id', ids) puts every id in the question's web address, and a very long address is
// refused, so long lists of ids are asked about 100 at a time
function groupsOf<T>(list: T[], size = 100): T[][] {
  const groups: T[][] = [];
  for (let i = 0; i < list.length; i += size) groups.push(list.slice(i, i + size));
  return groups;
}

// what each table's rows look like here (only the columns this file asks for)
type AccountRow = {
  id: string; email: string | null; company_name: string | null; employer_status: string | null;
  employer_note: string | null; employer_requested_at: string | null; employer_reviewed_at: string | null;
};
type CompanyRow = Record<string, string | number | null> & { employer_id: string; version: number };
type JobRow = { posted_by: string; status: string };
type NameRow = { id: string; company_name: string | null };

export type Employer = {
  id: string;
  login_email: string | null;
  company_name: string | null;
  employer_status: string | null;
  employer_note: string | null;
  requested_at: string | null;
  reviewed_at: string | null;
  company: Record<string, string | null>;
  company_version: number;
  job_counts: JobCounts;
  flags: string[];
};

// Reads employer accounts in the shape the admin page uses (see the top of this file):
//   { status }  only the ones in that state      { id }  just that one      {}  every employer
// Gives back the list (maybe empty), or null if the database failed (already printed).
// (The security review of P4, B1, asked for the name and the company profile in ONE question, so a
// name change can't land between the two reads. That needs an "embedded select", which the tests'
// fake database can't answer yet, so it's still two questions for now)
async function readEmployers(filter: { status?: string; id?: string }): Promise<Employer[] | null> {
  // 1. the accounts themselves. Only role 'employer': students and admins are never listed here
  const accounts = await readAll<AccountRow>('employer accounts', (from, to) => {
    let query = supabase.from('profiles').select(ACCOUNT_COLUMNS).eq('role', 'employer');
    if (filter.status) query = query.eq('employer_status', filter.status);
    if (filter.id) query = query.eq('id', filter.id);
    // the waiting ones (and "every employer"): oldest request first, like a line at a counter.
    // The others: the newest decision first. ("id" last keeps the order the same between pages)
    query = !filter.status || filter.status === 'awaiting'
      ? query.order('employer_requested_at', { ascending: true, nullsFirst: false })
      : query.order('employer_reviewed_at', { ascending: false, nullsFirst: false });
    return query.order('id').range(from, to);
  });
  if (!accounts) return null;
  if (accounts.length === 0) return [];

  // 2. their company profiles and how many listings they have in each status, 100 accounts at a time.
  // Only the listings' status is read (not their text): the admin page only shows the counts here
  const companies = new Map<string, CompanyRow>();
  const counts = new Map<string, JobCounts>();
  for (const account of accounts) {
    counts.set(account.id, Object.fromEntries(JOB_STATUSES.map((status) => [status, 0])) as JobCounts);
  }
  for (const group of groupsOf(accounts.map((account) => account.id))) {
    const [details, jobs] = await Promise.all([
      readAll<CompanyRow>('company profiles', (from, to) =>
        supabase.from('employer_profiles').select(COMPANY_COLUMNS).in('employer_id', group).order('employer_id').range(from, to)),
      readAll<JobRow>('employer listings', (from, to) =>
        supabase.from('jobs').select('id, posted_by, status').eq('source', 'employer').in('posted_by', group).order('id').range(from, to)),
    ]);
    if (!details || !jobs) return null;
    for (const row of details) companies.set(row.employer_id, row);
    for (const job of jobs) {
      const theirs = counts.get(job.posted_by);
      // (a status this file doesn't know can't happen: the database only allows these six)
      if (theirs && job.status in theirs) theirs[job.status as keyof JobCounts] += 1;
    }
  }

  // 3. every verified employer's name, for the "same name as a verified employer" flag
  const verified = await readAll<NameRow>('verified employer names', (from, to) =>
    supabase.from('profiles').select('id, company_name').eq('role', 'employer').eq('employer_status', 'verified').order('id').range(from, to));
  if (!verified) return null;
  // the name's "skeleton" (sameNameKey in listing-flags.ts) -> the verified employers with it (their
  // id and name as they typed it)
  const verifiedNames = new Map<string, NameRow[]>();
  for (const row of verified) {
    const key = sameNameKey(row.company_name);
    if (key === '') continue;
    verifiedNames.set(key, [...(verifiedNames.get(key) ?? []), row]);
  }

  return accounts.map((account) => {
    const saved = companies.get(account.id);
    // every company field, null where there's no company profile row yet (or the box is empty)
    const company = Object.fromEntries(COMPANY_FIELDS.map((field) => [field, (saved?.[field] ?? null) as string | null]));
    // another verified employer (not this one) with a name that looks the same
    const twin = (verifiedNames.get(sameNameKey(account.company_name)) ?? []).find((row) => row.id !== account.id);
    return {
      id: account.id,
      login_email: account.email,
      company_name: account.company_name,
      employer_status: account.employer_status,
      employer_note: account.employer_note,
      requested_at: account.employer_requested_at,
      reviewed_at: account.employer_reviewed_at,
      company,
      // no company profile row yet counts as version 0 (the database function counts it the same way)
      company_version: saved ? Number(saved.version) : 0,
      job_counts: counts.get(account.id)!,
      flags: flagsFor({
        loginEmail: account.email, companyName: account.company_name, website: company.website ?? null,
        attestedAt: company.attested_at ?? null, verifiedTwin: twin?.company_name ?? null,
      }),
    };
  });
}


// ---------- flags: things for the admin to check by hand ----------
// (the helpers for websites, emails and names are in listing-flags.ts, shared with the listing flags)

// The flags for one employer: plain sentences for the admin page. Only the CONFIRMED login email is
// checked here; the business email they typed never is (nothing proves they own it: decision D12)
function flagsFor(employer: {
  loginEmail: string | null; companyName: string | null; website: string | null; attestedAt: string | null;
  verifiedTwin: string | null;   // the name of another verified employer whose name looks the same, or null
}): string[] {
  const flags: string[] = [];
  const email = emailDomain(employer.loginEmail);
  const site = websiteDomain(employer.website);

  if (email === '') {
    flags.push('No login email on this account, so there\'s no email to check against the website');
  } else if (FREE_EMAIL_DOMAINS.has(email)) {
    flags.push(`Logs in with a free email address (${email}), which doesn't show they work at this organization`);
  } else if (site !== '' && !sameSite(email, site)) {
    // (only for a work-looking email: a free one never matches a website, and is flagged above)
    flags.push(`Login email's domain (${email}) doesn't match the website's (${site})`);
  }

  if (!employer.website) flags.push('No website yet');

  // a website address with another name hidden inside it, like https://bakery.com.evil.io/
  // (the security review of P4, B3)
  const hidden = site === '' ? null : hiddenName(site);
  if (hidden) {
    flags.push(`Website's address (${site}) has "${hidden.looksLike}" inside it, but it really goes to ${hidden.really}: a trick to look like another site`);
  }

  if (!employer.attestedAt) {
    flags.push('Never ticked the box saying they\'re 18 or older, allowed to post for this organization, and will follow the rules');
  }

  if (employer.verifiedTwin !== null) {
    flags.push(`Same name as an employer that's already verified ("${employer.verifiedTwin}")`);
  }

  // the alphabets the name's letters come from (after NFKC, so fancy letters count as plain ones)
  const name = (employer.companyName ?? '').normalize('NFKC');
  const alphabets = LOOK_ALIKE_ALPHABETS.filter(([, pattern]) => pattern.test(name)).map(([alphabet]) => alphabet);
  if (alphabets.length > 1) {
    flags.push(`Company name mixes alphabets (${alphabets.join(' and ')}), a trick to look like another name`);
  }
  return flags;
}


// ---------- the routes: Companies ----------

// GET /api/admin/employers?status=...: see the top of this file
router.get('/employers', async (req, res) => {
  const status = req.query.status;
  // no status (or an empty one) = every employer. Anything else has to be one of the four states
  // (?status=a&status=b arrives as a list, which isn't one either)
  const every = status === undefined || status === '';
  if (!every && (typeof status !== 'string' || !EMPLOYER_STATUSES.includes(status))) {
    return res.status(400).json({ error: 'status has to be awaiting, verified, rejected, or suspended (or left out for every employer)', field: 'status' });
  }
  const employers = await readEmployers(every ? {} : { status: status as string });
  if (!employers) return res.status(500).json({ error: 'Database error' });
  res.json({ employers });
});


// Reads the note out of a status change or a listing's "needs changes". Required unless verifying
// (then it may be left out).
// Cleaned like the rest of the site's one-line text (listing-rules.ts): invisible characters removed,
// line breaks and runs of spaces made into single spaces. It's shown to the employer as one paragraph
function readNote(value: unknown, status: string): { note: string | null } | { problem: string } {
  const text = value === undefined || value === null ? '' : value;
  if (typeof text !== 'string') return { problem: 'The note has to be text' };
  if (brokenText(text)) return { problem: 'The note has a character we can\'t save. Try typing it again' };
  const note = oneLine(text);
  if (note === '') {
    return status === 'verified' ? { note: null } : { problem: 'Write a note saying why: the employer sees it' };
  }
  if (letters(note) > MOST_NOTE_LETTERS) return { problem: `The note can be at most ${MOST_NOTE_LETTERS} letters` };
  return { note };
}

// The request body as an object to read fields from ({} for no body, or a list, or plain text).
// Only the fields each route names are ever read: anything else in it (like acting_admin) is ignored
function bodyOf(body: unknown): Record<string, unknown> {
  return (typeof body === 'object' && body !== null && !Array.isArray(body) ? body : {}) as Record<string, unknown>;
}

// POST /api/admin/employers/:id/status: see the top of this file
router.post('/employers/:id/status', async (req, res) => {
  const id = req.params.id;
  if (!UUID.test(id)) return res.status(404).json({ error: 'No employer with that id' });

  // only status, note and company_version are read from the body: anything else (like
  // acting_admin) is ignored
  const body = bodyOf(req.body);
  const status = body.status;
  if (typeof status !== 'string' || !ADMIN_STATUSES.includes(status)) {
    return res.status(400).json({ error: 'status has to be verified, rejected, or suspended', field: 'status' });
  }
  const read = readNote(body.note, status);
  if ('problem' in read) return res.status(400).json({ error: read.problem, field: 'note' });

  // verifying: which version of the company profile the admin read (company_version in the list).
  // A whole number, 0 or more (0 = they had no company profile yet). Not needed for anything else
  const seenVersion = body.company_version;
  if (status === 'verified' && (typeof seenVersion !== 'number' || !Number.isInteger(seenVersion) || seenVersion < 0)) {
    return res.status(400).json({ error: 'Send the company_version you read, to verify this company', field: 'company_version' });
  }

  // the database function does the whole change at once (see the top of this file).
  // acting_admin is who's logged in (from the login token), never something the request says.
  // seen_company_version: the function refuses to verify if the company profile has changed since
  const { data: hidden, error } = await supabase.rpc('set_employer_status', {
    target_id: id,
    new_status: status,
    admin_note: read.note,
    acting_admin: req.user!.id,
    seen_company_version: status === 'verified' ? seenVersion : null,
  });
  if (error) {
    // the function stops with these messages ("raise exception" in employer-portal.sql)
    const message = typeof error.message === 'string' ? error.message : '';
    // 40001: the company profile changed while the admin was reading it (nothing was changed)
    if (error.code === '40001') {
      return res.status(409).json({ error: 'This company\'s profile changed while you were reading it. Reload to see the new version.', reason: 'changed' });
    }
    // 40P01: a "deadlock". Two changes to the same rows at the same moment were each waiting for the
    // other, so the database stopped this one (and undid it). Nothing changed; trying again works
    if (error.code === '40P01') return res.status(409).json(BUSY);
    if (message.includes('No employer profile')) return res.status(404).json({ error: 'No employer with that id' });
    if (message.includes('Nobody can review their own account')) {
      return res.status(403).json({ error: 'You can\'t review your own account' });
    }
    console.error('admin: setting an employer\'s state failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }

  // listings may have just been taken down: forget Opportunities' 5-minute copy, so students stop
  // seeing them on their next request (verifying changes no listing, but forgetting costs nothing)
  forgetOpenJobs();

  // the employer as it is now, in the same shape as the list. If reading it fails, the change still
  // happened, so the answer still says so (employer: null; the page reloads its list anyway)
  const now = await readEmployers({ id });
  res.json({ employer: now?.[0] ?? null, hidden: Number(hidden) || 0 });
});


// ---------- reading listings ----------

// what a listing row looks like here: every ADMIN_JOB_COLUMNS column (and maybe approved_copy).
// Only the ones this file uses are named
type ListingRow = Record<string, unknown> & {
  id: string; posted_by: string; status: string; version: number; approved_version: number | null;
  submitted_at: string | null; approved_copy?: unknown;
};
type EditableListing = ListingRow & { deadline: string | null; reviewed_at: string | null };
type ListingAnswer = PromiseLike<{ data: unknown[] | null; error: { code?: string; message?: string } | null }>;
type OwnerRow = { id: string; email: string | null; company_name: string | null; employer_status: string | null };

// Reads listing rows, 1000 at a time, with the columns given (see readAll). Gives back { rows }, or
// { error } with the database's error (nothing printed yet: readListingRows decides what it means)
async function readPages(ask: (columns: string, from: number, to: number) => ListingAnswer, columns: string):
  Promise<{ rows: ListingRow[] } | { error: unknown }> {
  const rows: ListingRow[] = [];
  for (let from = 0; from < 50 * PAGE; from += PAGE) {
    const { data, error } = await ask(columns, from, from + PAGE - 1);
    if (error || !data) return { error: error ?? 'no data' };
    rows.push(...(data as ListingRow[]));
    if (data.length < PAGE) break;
  }
  return { rows };
}

// said once per server start: the approved_copy column isn't in the database yet (see below)
let saidCopyMissing = false;

// Reads listing rows with every admin column and approved_copy. If the database says approved_copy
// doesn't exist (42703: that part of employer-portal.sql hasn't been run yet), it asks again
// without it, so the list still works (changed_fields is [] then). Any other failure: null (printed)
async function readListingRows(ask: (columns: string, from: number, to: number) => ListingAnswer): Promise<ListingRow[] | null> {
  let read = await readPages(ask, WITH_APPROVED_COPY);
  if ('error' in read) {
    const error = read.error as { code?: string; message?: string };
    if (error?.code === '42703' && /approved_copy/.test(error.message ?? '')) {
      if (!saidCopyMissing) {
        console.error('admin: jobs.approved_copy isn\'t in the database yet (run employer-portal.sql again), so changed_fields is [] for now');
        saidCopyMissing = true;
      }
      read = await readPages(ask, ADMIN_JOB_COLUMNS);
    }
  }
  if ('error' in read) {
    console.error('admin: reading listings failed:', read.error);
    return null;
  }
  return read.rows;
}

// Reads employer listings in the shape the admin page uses (see "listing" at the top of this file):
//   { status }       the ones in that status       { reported: true }  the ones with open reports
//   { id }           just that one (any status)
// Gives back the list (maybe empty), or null if the database failed (already printed)
async function readListings(filter: { status: string } | { reported: true } | { id: string }): Promise<Record<string, unknown>[] | null> {
  // how many open reports each listing has (filled in step 1 for "reported", step 2 otherwise)
  const openReports = new Map<string, number>();
  const countReports = (reports: { job_id: string }[]) => {
    for (const report of reports) openReports.set(report.job_id, (openReports.get(report.job_id) ?? 0) + 1);
  };

  // 1. the listings themselves. Always only source 'employer': imported jobs are never reviewed here
  let rows: ListingRow[] = [];
  if ('reported' in filter) {
    // first the reports nobody has dealt with yet (resolved_at empty), then their listings.
    // (A report on a deleted listing has no job_id anymore: P11's Reports tab shows those)
    const reports = await readAll<{ job_id: string }>('open reports', (from, to) =>
      supabase.from('job_reports').select('id, job_id').is('resolved_at', null).not('job_id', 'is', null).order('id').range(from, to));
    if (!reports) return null;
    countReports(reports);
    for (const group of groupsOf([...openReports.keys()])) {
      const part = await readListingRows((columns, from, to) =>
        supabase.from('jobs').select(columns).eq('source', 'employer').in('id', group).order('id').range(from, to));
      if (!part) return null;
      rows.push(...part);
    }
  } else {
    const read = await readListingRows((columns, from, to) => {
      let query = supabase.from('jobs').select(columns).eq('source', 'employer');
      query = 'id' in filter ? query.eq('id', filter.id) : query.eq('status', filter.status);
      // the queue: the one sent for review longest ago first, like a line at a counter.
      // The others: the newest review first. ("id" last keeps the order the same between pages)
      query = 'status' in filter && filter.status === 'pending'
        ? query.order('submitted_at', { ascending: true, nullsFirst: false })
        : query.order('reviewed_at', { ascending: false, nullsFirst: false });
      return query.order('id').range(from, to);
    });
    if (!read) return null;
    rows = read;
  }
  if (rows.length === 0) return [];

  // 2. who posted them (their account and company website) and, unless step 1 counted them, their
  // open reports. 100 at a time (see groupsOf)
  const owners = new Map<string, OwnerRow>();
  const websites = new Map<string, string | null>();
  for (const group of groupsOf([...new Set(rows.map((row) => row.posted_by))])) {
    const [people, companies] = await Promise.all([
      readAll<OwnerRow>('listing owners', (from, to) =>
        supabase.from('profiles').select('id, email, company_name, employer_status').in('id', group).order('id').range(from, to)),
      readAll<{ employer_id: string; website: string | null }>('company websites', (from, to) =>
        supabase.from('employer_profiles').select('employer_id, website').in('employer_id', group).order('employer_id').range(from, to)),
    ]);
    if (!people || !companies) return null;
    for (const person of people) owners.set(person.id, person);
    for (const company of companies) websites.set(company.employer_id, company.website);
  }
  if (!('reported' in filter)) {
    for (const group of groupsOf(rows.map((row) => row.id))) {
      const reports = await readAll<{ job_id: string }>('open reports', (from, to) =>
        supabase.from('job_reports').select('id, job_id').in('job_id', group).is('resolved_at', null).order('id').range(from, to));
      if (!reports) return null;
      countReports(reports);
    }
  }

  // 3. each listing in the page's shape. approved_copy itself isn't sent: changed_fields says it
  const listings = rows.map((row) => {
    const { approved_copy: approvedCopy, ...job } = row;
    const owner = owners.get(row.posted_by);
    const website = websites.get(row.posted_by) ?? null;
    return {
      ...job,
      employer: {
        id: row.posted_by,
        company_name: owner?.company_name ?? null,
        employer_status: owner?.employer_status ?? null,
        login_email: owner?.email ?? null,
        website,
      },
      open_reports: openReports.get(row.id) ?? 0,
      // approved once, and changed since (an open, paused or closed listing always holds its approved
      // version, so this is only ever true for a waiting or "needs changes" one)
      edited_since_approval: row.approved_version !== null && row.approved_version !== undefined && row.version !== row.approved_version,
      changed_fields: changedFields(row, approvedCopy),
      flags: listingFlags(row, { website, loginEmail: owner?.email ?? null }),
    };
  });
  // reported: the most open reports first; the same number: the one sent for review longest ago first
  if ('reported' in filter) {
    const sent = (listing: Record<string, unknown>) => String(listing.submitted_at ?? '9999');
    listings.sort((a, b) => b.open_reports - a.open_reports || (sent(a) < sent(b) ? -1 : sent(a) > sent(b) ? 1 : 0));
  }
  return listings;
}

// The listing's id, version and status, if it's an employer listing: { listing } (null when there's
// no such employer listing), or { failed: true } if the database failed (already printed)
async function findListing(id: string): Promise<{ listing: { id: string; version: number; status: string } | null } | { failed: true }> {
  const { data, error } = await supabase.from('jobs').select('id, version, status').eq('id', id).eq('source', 'employer').maybeSingle();
  if (error) {
    console.error('admin: looking up a listing failed:', error);
    return { failed: true };
  }
  return { listing: data };
}

// Answers for review_job stopping with an error (approve or reject). Gives back true if it answered
function answeredReviewError(res: express.Response, error: { code?: string; message?: string }): boolean {
  const message = typeof error.message === 'string' ? error.message : '';
  if (message.includes('Nobody can review their own listing')) {
    res.status(403).json({ error: 'You can\'t review your own listing' });
    return true;
  }
  // 23514 from jobs_employer_open_rules (employer-portal.sql step 8): the company isn't verified
  if (error.code === '23514' && /verified/i.test(message)) {
    res.status(409).json({ error: 'The company isn\'t verified yet, so its listings can\'t go live', reason: 'unverified' });
    return true;
  }
  // 40P01: a deadlock (see the employers route above). Nothing changed; trying again works
  if (error.code === '40P01') {
    res.status(409).json(BUSY);
    return true;
  }
  // (the route checks the note first, so this only happens if the two checks ever disagree)
  if (message.includes('Say what needs to change')) {
    res.status(400).json({ error: 'Write a note saying why: the employer sees it', field: 'note' });
    return true;
  }
  return false;
}


// ---------- the routes: Listings ----------

// GET /api/admin/jobs?status=...: see the top of this file
router.get('/jobs', async (req, res) => {
  // no status (or an empty one) = the queue of listings waiting for review
  const status = req.query.status === undefined || req.query.status === '' ? 'pending' : req.query.status;
  if (typeof status !== 'string' || !LISTING_FILTERS.includes(status)) {
    return res.status(400).json({ error: 'status has to be pending, open, paused, closed, rejected, or reported', field: 'status' });
  }
  const jobs = await readListings(status === 'reported' ? { reported: true } : { status });
  if (!jobs) return res.status(500).json({ error: 'Database error' });
  res.json({ jobs });
});

// POST /api/admin/jobs/:id/approve: see the top of this file
router.post('/jobs/:id/approve', async (req, res) => {
  const id = req.params.id;
  if (!UUID.test(id)) return res.status(404).json({ error: 'No listing with that id' });

  // the version the admin read: a whole number, 1 or more (only version is read from the body)
  const version = bodyOf(req.body).version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return res.status(400).json({ error: 'Send the version of the listing you read, to approve it', field: 'version' });
  }

  // an employer listing with that id? (an imported job, or nothing: 404)
  const found = await findListing(id);
  if ('failed' in found) return res.status(500).json({ error: 'Database error' });
  if (!found.listing) return res.status(404).json({ error: 'No listing with that id' });

  // the database function does the whole approval at once: it checks the version and the status,
  // opens the listing (refused if the company isn't verified), stamps who and when (the first
  // approval also sets posted_at), resolves its open reports, and writes an admin_actions row.
  // acting_admin is who's logged in (from the login token), never something the request says
  const { data: changed, error } = await supabase.rpc('review_job', {
    target_job: id,
    decision: 'approve',
    seen_version: version,
    admin_note: null,
    acting_admin: req.user!.id,
  });
  if (error) {
    if (answeredReviewError(res, error)) return;
    console.error('admin: approving a listing failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  // false: the employer changed it since the admin read it, or it isn't waiting anymore
  if (changed !== true) {
    return res.status(409).json({ error: 'This listing changed while you were reading it, or isn\'t waiting for review anymore. Reload.', reason: 'changed' });
  }

  // it's live: forget Opportunities' 5-minute copy, so students see it on their next request
  forgetOpenJobs();
  // the listing as it is now, in the list's shape (null if reading it back failed: it still worked)
  const now = await readListings({ id });
  res.json({ job: now?.[0] ?? null });
});

// POST /api/admin/jobs/:id/reject: see the top of this file
router.post('/jobs/:id/reject', async (req, res) => {
  const id = req.params.id;
  if (!UUID.test(id)) return res.status(404).json({ error: 'No listing with that id' });

  // the note the employer sees: required (only note is read from the body)
  const read = readNote(bodyOf(req.body).note, 'rejected');
  if ('problem' in read) return res.status(400).json({ error: read.problem, field: 'note' });

  const found = await findListing(id);
  if ('failed' in found) return res.status(500).json({ error: 'Database error' });
  if (!found.listing) return res.status(404).json({ error: 'No listing with that id' });

  // Rejecting works on whatever the listing says now, so it gets the current version (the function
  // doesn't need it to match: an employer editing over and over can't dodge a takedown). It's only
  // written in the admin_actions row, so the log says which version was rejected.
  // The function also takes its link off students' trackers and resolves its open reports
  const { data: changed, error } = await supabase.rpc('review_job', {
    target_job: id,
    decision: 'reject',
    seen_version: found.listing.version,
    admin_note: read.note,
    acting_admin: req.user!.id,
  });
  if (error) {
    if (answeredReviewError(res, error)) return;
    console.error('admin: rejecting a listing failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  // false: it's a draft or already "needs changes" (nothing to send back or take down)
  if (changed !== true) {
    return res.status(409).json({ error: 'This listing isn\'t waiting for review or live anymore, so there\'s nothing to send back. Reload.', reason: 'changed' });
  }

  // students may have just lost it: forget Opportunities' 5-minute copy
  forgetOpenJobs();
  const now = await readListings({ id });
  res.json({ job: now?.[0] ?? null });
});

// Read and save only an employer listing. The status and version in the
// update's filters protect a review or an employer edit that raced this one.
router.patch('/jobs/:id', async (req, res) => {
  const id = req.params.id;
  if (!UUID.test(id)) return res.status(404).json({ error: 'No listing with that id' });
  const { version, fields } = bodyOf(req.body);
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return res.status(400).json({ error: 'Send the version of the listing you read, to edit it', field: 'version' });
  }

  const { data: job, error: findError } = await supabase.from('jobs').select(ADMIN_JOB_COLUMNS)
    .eq('id', id).eq('source', 'employer').maybeSingle().overrideTypes<EditableListing, { merge: false }>();
  if (findError) {
    console.error('admin: looking up a listing to edit failed:', findError);
    return res.status(500).json({ error: 'Database error' });
  }
  if (!job) return res.status(404).json({ error: 'No listing with that id' });
  if (job.posted_by === req.user!.id) return res.status(403).json({ error: 'You can\'t review your own listing' });
  const stale = { error: 'This listing changed while you were reading it. Reload.', reason: 'changed' };
  if (job.version !== version) return res.status(409).json(stale);

  const read = readListingFields(fields, job);
  if ('problem' in read) return res.status(400).json({ error: read.problem, field: read.field });
  const changes = Object.fromEntries(
    Object.entries(read.fields).filter(([field, value]) => JSON.stringify(value ?? null) !== JSON.stringify(job[field] ?? null)),
  );
  if (Object.keys(changes).length === 0) {
    return res.status(400).json({ error: 'Nothing to change', field: 'fields' });
  }
  if (['pending', 'open', 'paused', 'closed'].includes(job.status)) {
    // An old deadline may already have passed. An edit to other fields can
    // leave it in place; readListingFields already checked any new deadline.
    const problem = listingReadyProblem({ ...job, ...changes, deadline: null });
    if (problem) return res.status(400).json({ error: problem.problem, field: problem.field });
  }

  // The review stamp keeps the shown version approved and writes the audit
  // record inside the same transaction (employer-portal.sql, step 7).
  const previousReview = Date.parse(job.reviewed_at ?? '');
  const reviewedAt = new Date(Number.isFinite(previousReview) ? Math.max(Date.now(), previousReview + 1) : Date.now()).toISOString();
  let update = supabase.from('jobs').update({ ...changes, reviewed_at: reviewedAt, reviewed_by: req.user!.id })
    .eq('id', id).eq('source', 'employer').eq('version', version).eq('status', job.status);
  update = job.reviewed_at == null ? update.is('reviewed_at', null) : update.eq('reviewed_at', job.reviewed_at);
  update = job.deadline == null ? update.is('deadline', null) : update.eq('deadline', job.deadline);
  const { data: changed, error } = await update.select('id').maybeSingle();
  if (error) {
    if (answeredReviewError(res, error)) return;
    console.error('admin: editing a listing failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  if (!changed) return res.status(409).json(stale);
  forgetOpenJobs();
  const now = await readListings({ id });
  res.json({ job: now?.[0] ?? null });
});

// DELETE /api/admin/jobs/:id: see the top of this file
router.delete('/jobs/:id', async (req, res) => {
  const id = req.params.id;
  if (!UUID.test(id)) return res.status(404).json({ error: 'No listing with that id' });

  // The SQL function records and removes an employer listing in one transaction.
  // It returns false for a missing or imported listing.
  const { data: gone, error } = await supabase.rpc('delete_admin_job', {
    target_job: id,
    acting_admin: req.user!.id,
  });
  if (error) {
    if (answeredReviewError(res, error)) return;
    console.error('admin: deleting a listing failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  if (gone !== true) return res.status(404).json({ error: 'No listing with that id' });

  // students may have just lost it: forget Opportunities' 5-minute copy
  forgetOpenJobs();
  res.status(204).end();
});

export default router;

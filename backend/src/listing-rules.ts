// listing-rules.ts: the rules for what an employer may type into a listing (and their company
// profile), as plain functions with no database and no routes, so they're easy to test on their own
// (listing-rules.test.ts) and every route uses the same ones.
//
// Moved here from jobs.ts on 2026-12-05 (the employer portal, decision D27): Anthony's readJobFields
// and the text cleaners, with his tests. Package P5/P8 (2026-12-05) replaced readJobFields with
// readListingFields below, which reads EVERY listing field (Kevin asked for the extra ones, decision
// D16) with the employer portal's rules: an https apply link (D14), no emails, phone numbers or links
// in the text (D15), and a title rule that says which word is the problem (D17). Anthony's checks are
// all still in it (same limits, same cleaning); his tests moved over to the new reader.
//
// Every check here matches a check in backend/sql (jobs.sql, employer-portal.sql), so the database
// never has to refuse something we said was fine (it would only give a vague error). Change both together.
// No imports from routes or db.ts on purpose: this file must stay "pure"
// the title rule employer posts are checked against (the same list as jobs.sql step 5)
import { NOT_FOR_OUR_STUDENTS } from './job-sources/shared.js';

// the values each field allows: the same lists as the checks in backend/sql/jobs.sql and
// employer-portal.sql step 3. (jobs.ts's filters use the first three, so a new type only has to be
// added here)
export const TYPES = ['internship', 'co-op', 'research', 'program'];
export const LEVELS = ['high-school', 'college', 'both'];
export const SETTINGS = ['remote', 'hybrid', 'on-site'];
export const EMPLOYMENT_TYPES = ['full-time', 'part-time', 'contract'];
export const PAY_PERIODS = ['hour', 'week', 'month', 'year', 'total'];
// "who can apply": high school grades and college years (checkboxes)
export const ELIGIBLE_YEARS = ['grade-9', 'grade-10', 'grade-11', 'grade-12', 'first-year', 'second-year', 'third-year', 'fourth-year', 'fifth-year'];
// "what to send" (checkboxes)
export const REQUIRED_DOCUMENTS = ['resume', 'cover-letter', 'transcript', 'portfolio', 'references', 'writing-sample'];

// today as YYYY-MM-DD, in Boston time (where our students are).
// 'en-CA' just happens to write dates as YYYY-MM-DD. without timeZone it would use whatever
// clock the server runs on, and servers often run on UTC, which turns into "tomorrow"
// at 7pm Boston time and would hide jobs due today too early.
export function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

// the same day one year from today (Boston). A deadline can be at most this far ahead (decision D3).
// (For Feb 29 this gives "next year's Feb 29", which doesn't exist, but it's only ever compared as
// text, where it still sorts in the right place)
export function oneYearFromToday(): string {
  const [year, rest] = [today().slice(0, 4), today().slice(4)];
  return `${Number(year) + 1}${rest}`;
}

// 500: the same limit as a tracker card's link (applications.sql). Students save a job's
// apply_url onto their tracker, so a longer one could never be saved there
const MOST_URL_LETTERS = 500;

// the caps on how many listings one employer account can have (decisions D10, and the database
// engineer's notes, 18):
//   - 500 in total, drafts and closed ones too, so nobody can fill the database by posting and
//     deleting or closing over and over (Anthony's cap from JB5)
//   - 100 "active" (waiting for review, live, or paused) for a verified employer. Closed ones don't
//     count, so closing an old listing frees a place (also Anthony's)
//   - 3 waiting for review for an employer we haven't verified yet ("3 of 3 waiting for review")
// They're soft limits: two requests at the exact same moment could both get in, which is fine
// (they only stop one account posting thousands)
export const MOST_JOBS_PER_EMPLOYER = 500;
export const MOST_ACTIVE_JOBS_PER_EMPLOYER = 100;
export const MOST_WAITING_BEFORE_VERIFIED = 3;

// the longest company name (letters, not bytes). POST /api/auth/employer-request and the company
// profile (PUT /api/employer/company) both use it
export const MOST_COMPANY_LETTERS = 100;

// counts letters, not code units (an emoji is one letter here, but two in .length)
export const letters = (text: string) => Array.from(text).length;

// invisible characters ("default ignorable" in Unicode: zero-width spaces, the ones that flip text
// right-to-left, variation selectors, fillers...). They can make "P​hD" slip past the title rule,
// or make a company name look like another one, so they're removed. Except two: the zero-width
// joiner and non-joiner (‌, ‍) hold emoji like 👩‍💻 together and are part of normal
// spelling in some languages (Persian), so they stay. The title rule checks a copy without them
// too (ALL_INVISIBLE), so they can't sneak a grad-school title past it either
export const INVISIBLE = /(?![‌‍])\p{Default_Ignorable_Code_Point}/gu;
export const ALL_INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

// text that's nothing but the two joiners INVISIBLE keeps (and spaces) looks empty on screen,
// so it counts as empty: otherwise a title of only "‍" would get past "a title is required"
const onlyInvisible = (text: string) => text.replace(ALL_INVISIBLE, '').trim() === '';

// one line of text: accents joined onto their letters, invisible characters removed, control
// characters (like a tab or a newline) turned into spaces, runs of spaces made into one, and
// the ends trimmed. Nothing visible left -> ''
export const oneLine = (text: string) => {
  const line = text.normalize('NFC').replace(INVISIBLE, '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  return onlyInvisible(line) ? '' : line;
};

// several lines of text (the description): the same, but the line breaks stay.
// \r\n (Windows line breaks) become \n, and other control characters (like the "null"
// character \u0000, which Postgres refuses to store) are removed. Nothing visible left -> ''
export const manyLines = (text: string) => {
  const lines = text.normalize('NFC').replace(INVISIBLE, '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim();
  return onlyInvisible(lines) ? '' : lines;
};

// text from a request can hold half of an emoji (a "lone surrogate", e.g. "\ud800"), which
// Postgres can't store either. isWellFormed() is false for those
export const brokenText = (text: string) => !text.isWellFormed();

// is this a real day written as YYYY-MM-DD? ("2027-02-30" isn't: Date would roll it into March.
// Year 0000 isn't either: JavaScript allows it, but Postgres has no year 0 and would refuse it)
export function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}


// ---------- the listing's fields ----------

// every field an employer fills in on the Post form (decision D16). Everything else on a listing
// (status, organization, posted_by, source, version, the review columns...) is the server's or an
// admin's to decide: a request that sends them is ignored
export const LISTING_FIELDS = [
  'title', 'type', 'level', 'location', 'setting', 'paid', 'pay_text', 'description', 'requirements', 'apply_url', 'deadline',
  'department', 'responsibilities', 'skills', 'employment_type', 'start_date', 'end_date', 'pay_min', 'pay_max', 'pay_period',
  'benefits', 'coop_term', 'duration_weeks', 'eligible_majors', 'eligible_years', 'min_age', 'min_experience_years', 'schedule',
  'apply_instructions', 'required_documents',
];

// the fields an admin's approval covers: the same list as jobs_count_employer_edits in
// employer-portal.sql step 7 (and approved_copy, step 13). That's every listing field except the
// deadline (which an employer may change on a live listing without a new review, decision D3), plus
// the company name the listing shows (organization, copied from the company profile)
export const REVIEWED_FIELDS = ['organization', ...LISTING_FIELDS.filter((field) => field !== 'deadline')];

// what each box is called on the Post form, for messages
export const LISTING_LABELS: Record<string, string> = {
  title: 'Title', type: 'Type', level: 'Who it\'s for', location: 'Location', setting: 'Setting', paid: 'Paid',
  pay_text: 'Pay', description: 'Description', requirements: 'Requirements', apply_url: 'Apply link', deadline: 'Deadline',
  department: 'Department', responsibilities: 'Responsibilities', skills: 'Skills', employment_type: 'Employment type',
  start_date: 'Start date', end_date: 'End date', pay_min: 'Lowest pay', pay_max: 'Highest pay', pay_period: 'Pay period',
  benefits: 'Benefits', coop_term: 'Co-op term', duration_weeks: 'Length (weeks)', eligible_majors: 'Majors',
  eligible_years: 'Grades and years', min_age: 'Minimum age', min_experience_years: 'Experience (years)', schedule: 'Schedule',
  apply_instructions: 'How to apply', required_documents: 'What to send',
};

// one line of text, and the most letters each may have (the same as the checks in jobs.sql /
// employer-portal.sql where there is one; Anthony's limits for the older fields)
const ONE_LINE: Record<string, number> = { title: 150, location: 200, pay_text: 100, department: 100, coop_term: 50, schedule: 200 };
// several lines of text
const MANY_LINES: Record<string, number> = { description: 5000, apply_instructions: 2000 };
// lists of short lines, typed one per line: at most `most` lines (the database's cardinality checks),
// each at most `each` letters. Blank lines are dropped
const LISTS: Record<string, { most: number; each: number }> = {
  requirements: { most: 20, each: 300 }, responsibilities: { most: 20, each: 300 }, skills: { most: 30, each: 100 },
  benefits: { most: 20, each: 200 }, eligible_majors: { most: 40, each: 100 },
};
// one choice from a menu (or empty)
const CHOICES: Record<string, string[]> = { type: TYPES, level: LEVELS, setting: SETTINGS, employment_type: EMPLOYMENT_TYPES, pay_period: PAY_PERIODS };
// checkboxes: any of a fixed list (saved in the list's own order, each once)
const CHECKBOXES: Record<string, string[]> = { eligible_years: ELIGIBLE_YEARS, required_documents: REQUIRED_DOCUMENTS };
// whole numbers, from..to (the database's checks)
const WHOLE_NUMBERS: Record<string, [number, number]> = { duration_weeks: [1, 104], min_age: [13, 21], min_experience_years: [0, 15] };
// amounts of money (numeric(10, 2) in the database: dollars and cents), at most this much
const MOST_PAY = 1000000;
// the text fields students will read: none of them can hold an email address, a phone number or
// a web link (decision D15, see findContactDetails below)
export const LISTING_TEXT_FIELDS = [...Object.keys(ONE_LINE), ...Object.keys(MANY_LINES), ...Object.keys(LISTS)];

export type Problem = { problem: string; field: string };
type Row = Record<string, unknown>;

// the listing fields of a row (a database row, or a request body), and nothing else
export function pickListingFields(row: Row): Row {
  return Object.fromEntries(LISTING_FIELDS.filter((field) => Object.hasOwn(row, field)).map((field) => [field, row[field]]));
}

// Reads the listing fields out of a request body and checks each one.
//   existing = the listing as it's saved now (PATCH), or null for a new one (POST)
// A new listing needs only a title (it starts as a draft); every other field that's sent is checked.
// A change (PATCH) checks only the fields that are sent. For the optional fields, null (or "")
// empties them. The deadline has to be from today to a year ahead, but only when it's NEW: an edit
// form sends every box back, and a listing whose deadline passed should still be editable (that
// deadline isn't changing).
// Fields that depend on each other (the pay range, the dates in order) are checked together, with
// what's saved now filling in the ones the body doesn't send.
// Gives back { fields } (only the listing fields that were sent, cleaned up) or { problem, field }
// (a plain message for a 400, and the form box it's about).
// Anything else in the body (status, source, posted_by, organization, id, version...) is ignored.
export function readListingFields(body: unknown, existing: Row | null): { fields: Row } | Problem {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { problem: 'Send the listing as { title, type, level, ... }', field: 'title' };
  }
  const input = body as Row;
  const fields: Row = {};
  // Object.hasOwn: only the body's own fields, never something inherited like "constructor"
  const has = (key: string) => Object.hasOwn(input, key) && input[key] !== undefined;
  const label = (key: string) => LISTING_LABELS[key] ?? key;

  for (const key of LISTING_FIELDS) {
    if (!has(key)) continue;
    const value = input[key];

    // first, text the database couldn't store (see brokenText), in any field we'd save
    const texts = Array.isArray(value) ? value : [value];
    if (texts.some((text) => typeof text === 'string' && brokenText(text))) {
      return { problem: `${label(key)} has a character we can't save. Try typing it again`, field: key };
    }

    const read = readOne(key, value, existing);
    if ('problem' in read) return read;
    fields[key] = read.value;
  }

  // a new listing needs a title, even as a draft (it's how the employer finds it again)
  if (!existing && !Object.hasOwn(fields, 'title')) return { problem: 'A title is required', field: 'title' };

  // the fields that go together, with what's saved filling in what wasn't sent
  const together = { ...(existing ? pickListingFields(existing) : {}), ...fields };
  const pairs = pairProblem(together);
  if (pairs) return pairs;
  return { fields };
}

// one field: { value } (cleaned) or a problem
function readOne(key: string, value: unknown, existing: Row | null): { value: unknown } | Problem {
  const label = LISTING_LABELS[key] ?? key;
  const empty = value === null || value === '';

  if (key === 'title') {
    const title = typeof value === 'string' ? oneLine(value) : '';
    if (title === '') return { problem: 'A title is required', field: key };
    if (letters(title) > ONE_LINE.title!) return { problem: `The title can be at most ${ONE_LINE.title} letters`, field: key };
    const word = titleProblem(title);
    if (word) return { problem: word, field: key };
    const contact = contactDetailsProblem(title, label, 'the Apply link box');
    if (contact) return { problem: contact, field: key };
    return { value: title };
  }

  if (key in ONE_LINE || key in MANY_LINES) {
    if (empty) return { value: null };
    if (typeof value !== 'string') return { problem: `${label} has to be text`, field: key };
    const text = key in MANY_LINES ? manyLines(value) : oneLine(value);
    const most = (ONE_LINE[key] ?? MANY_LINES[key])!;
    if (letters(text) > most) return { problem: `${label} can be at most ${most} letters`, field: key };
    const contact = contactDetailsProblem(text, label, 'the Apply link box');
    if (contact) return { problem: contact, field: key };
    return { value: text === '' ? null : text };
  }

  if (key in LISTS) {
    if (value === null) return { value: [] };
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
      return { problem: `${label} has to be a list of lines`, field: key };
    }
    const { most, each } = LISTS[key]!;
    const list = (value as string[]).map(oneLine).filter((item) => item !== '');
    if (list.length > most) return { problem: `${label} can have at most ${most} lines`, field: key };
    if (list.some((item) => letters(item) > each)) return { problem: `Each line of ${label} can be at most ${each} letters`, field: key };
    for (const item of list) {
      const contact = contactDetailsProblem(item, label, 'the Apply link box');
      if (contact) return { problem: contact, field: key };
    }
    return { value: list };
  }

  if (key in CHOICES) {
    if (empty) return { value: null };
    const allowed = CHOICES[key]!;
    if (typeof value !== 'string' || !allowed.includes(value)) return { problem: `${label} has to be one of: ${allowed.join(', ')}`, field: key };
    return { value };
  }

  if (key in CHECKBOXES) {
    if (value === null) return { value: [] };
    const allowed = CHECKBOXES[key]!;
    if (!Array.isArray(value) || !value.every((item) => typeof item === 'string' && allowed.includes(item))) {
      return { problem: `${label} can only have: ${allowed.join(', ')}`, field: key };
    }
    // each once, in the list's own order (so the same boxes ticked in another order aren't a "change")
    return { value: allowed.filter((item) => value.includes(item)) };
  }

  if (key in WHOLE_NUMBERS) {
    if (empty) return { value: null };
    const [low, high] = WHOLE_NUMBERS[key]!;
    // a form can send "16" as text: that's fine too
    const number = typeof value === 'string' && /^\d+$/.test(value.trim()) ? Number(value) : value;
    if (typeof number !== 'number' || !Number.isInteger(number) || number < low || number > high) {
      return { problem: `${label} has to be a whole number from ${low} to ${high}`, field: key };
    }
    return { value: number };
  }

  if (key === 'pay_min' || key === 'pay_max') {
    if (empty) return { value: null };
    // a number, or text like "25", "25.50" or "$1,200" (a $ in front and commas are fine)
    const typed = typeof value === 'string' ? value.trim().replace(/^\$/, '').replace(/,/g, '') : value;
    const number = typeof typed === 'string' && /^\d+(\.\d{1,2})?$/.test(typed) ? Number(typed) : typed;
    if (typeof number !== 'number' || !Number.isFinite(number) || number < 0 || number > MOST_PAY
      || Math.round(number * 100) !== Number((number * 100).toFixed(6))) {
      return { problem: `${label} has to be an amount from 0 to ${MOST_PAY.toLocaleString('en-US')}, like 18 or 18.50`, field: key };
    }
    return { value: number };
  }

  if (key === 'paid') {
    // true or false. "" (a form's empty choice) empties it
    if (empty) return { value: null };
    if (typeof value !== 'boolean') return { problem: 'Paid has to be yes or no (true or false)', field: key };
    return { value };
  }

  if (key === 'start_date' || key === 'end_date') {
    if (empty) return { value: null };
    if (typeof value !== 'string' || !isRealDate(value)) return { problem: `${label} has to be a date like 2027-06-01`, field: key };
    return { value };
  }

  if (key === 'deadline') {
    if (empty) return { value: null };
    if (typeof value !== 'string' || !isRealDate(value)) return { problem: 'Deadline has to be a date like 2027-03-01', field: key };
    // only a NEW deadline has to be from today to a year ahead (see readListingFields).
    // (YYYY-MM-DD text sorts like dates, so < and > work)
    if (!existing || value !== existing.deadline) {
      if (value < today()) return { problem: 'That deadline has already passed. Pick today or a later day', field: key };
      if (value > oneYearFromToday()) return { problem: 'A deadline can be at most a year from today', field: key };
    }
    return { value };
  }

  if (key === 'apply_url') {
    if (empty) return { value: null };
    const link = readApplyLink(value);
    return 'problem' in link ? { problem: link.problem, field: key } : { value: link.url };
  }

  return { problem: `${label} isn't a field we know`, field: key };   // (can't happen: every field is above)
}

// the fields that go together (the same rules as jobs_pay_range and jobs_dates_in_order in
// employer-portal.sql step 5): pay has an amount exactly when it has a period, the highest pay is
// at least the lowest, and the end date isn't before the start date. null when they're fine
function pairProblem(row: Row): Problem | null {
  const given = (key: string) => row[key] !== null && row[key] !== undefined;
  if ((given('pay_min') || given('pay_max')) && !given('pay_period')) {
    return { problem: 'Say what the pay is per (an hour, a week, a month, a year, or in total)', field: 'pay_period' };
  }
  if (given('pay_period') && !given('pay_min') && !given('pay_max')) {
    return { problem: 'Add the pay amount, or leave Pay period empty', field: 'pay_min' };
  }
  if (given('pay_min') && given('pay_max') && Number(row.pay_max) < Number(row.pay_min)) {
    return { problem: 'Highest pay can\'t be less than lowest pay', field: 'pay_max' };
  }
  if (given('start_date') && given('end_date') && String(row.end_date) < String(row.start_date)) {
    return { problem: 'End date can\'t be before the start date', field: 'end_date' };
  }
  return null;
}


// ---------- the apply link (decision D14) ----------

// link shorteners hide where a link really goes, so they're refused (D14's list)
const SHORTENERS = ['bit.ly', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd', 'cutt.ly', 'rebrand.ly', 'rb.gy', 'shorturl.at', 'tiny.cc'];
// a link that downloads a program or an archive instead of opening a page
const DOWNLOADS = /\.(exe|apk|zip|dmg|msi)$/i;

// is this host one of these sites, or a part of one ("www.bit.ly")?
const onSite = (host: string, sites: string[]) => sites.some((site) => host === site || host.endsWith(`.${site}`));

// Checks an apply link (decision D14). Gives back { url } (written the standard way) or { problem }.
//   - https only: "bakery.com" gets https:// added; http:// and anything else (javascript:,
//     mailto:...) are refused. The frontend opens it in a new tab, and a "javascript:..." link
//     would run code on our site (jobs.sql step 3 checks this too)
//   - no user name in front ("https://google.com@evil.example" really goes to evil.example)
//   - a real web address: a dot in the name, not an IP number, not "localhost"
//   - no link shorteners, no program or archive downloads, at most 500 letters
// No website? "A free Google Form or Microsoft Form link works" (the form says so); those are
// flagged for the admin (listingFlags below), never refused
export function readApplyLink(value: unknown): { url: string } | { problem: string } {
  if (typeof value !== 'string') return { problem: 'Apply link has to be a web address' };
  const typed = value.trim();
  // no spaces or invisible/control characters inside it (the tracker refuses links with spaces too)
  if (/[\s\p{C}]/u.test(typed)) return { problem: 'Apply link can\'t have spaces in it' };
  // something: in front ("http:", "mailto:", "javascript:") that isn't https: refused. (A colon
  // followed by a number is a port, like bakery.com:8443, not a scheme)
  const scheme = typed.match(/^([a-z][a-z0-9+.-]*):(?!\d)/i);
  if (scheme && scheme[1]!.toLowerCase() !== 'https') {
    return { problem: 'Apply link has to start with https:// (or leave it out: "bakery.com/jobs" works)' };
  }
  let url: URL;
  try {
    url = new URL(scheme ? typed : `https://${typed}`);
  } catch {
    return { problem: 'That doesn\'t look like a web address. Try one like https://bakery.com/jobs' };
  }
  if (url.protocol !== 'https:') return { problem: 'Apply link has to start with https://' };
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (url.username || url.password) return { problem: 'Apply link can\'t have a name and @ in front of the address' };
  const isNumbers = /^[\d.]+$/.test(host) || host.startsWith('[');
  if (isNumbers || host === 'localhost' || host.endsWith('.localhost') || !/\.[a-z0-9-]{2,}$/i.test(host)) {
    return { problem: 'That doesn\'t look like a web address. Try one like https://bakery.com/jobs' };
  }
  if (onSite(host, SHORTENERS)) return { problem: 'Use the full link, not a shortened one (like bit.ly), so students can see where it goes' };
  let path = url.pathname;
  try { path = decodeURIComponent(path); } catch { /* a broken %-code: check it as it is */ }
  if (DOWNLOADS.test(path)) return { problem: 'Apply link can\'t download a file (.exe, .apk, .zip, .dmg, .msi). Link to a page instead' };
  // url.href is the address written the standard way (a typed "HTTPS://Acme.com" becomes
  // "https://acme.com/"), so that's what we save. Its length is checked after, because writing it
  // the standard way can make it longer
  if (letters(url.href) > MOST_URL_LETTERS) return { problem: `Apply link can be at most ${MOST_URL_LETTERS} letters` };
  return { url: url.href };
}


// ---------- the title rule (decision D17) ----------

// "New grad" means a job for people who just finished college: not for our students either
const NEW_GRAD = /\bnew[\s-]+grad(?:uate)?s?\b/gi;
// The title rule (the same list as jobs.sql step 5: PhD, doctoral, postdoc, master's, MBA, graduate,
// grad): ScoutSearch only lists jobs for high school and undergraduate students. Gives back a
// message that names the word and, when it can, suggests a rewording, or null if the title is fine
// (the employer gets a clear message instead of the database's "server error")
export function titleProblem(title: string): string | null {
  const plain = title.replace(ALL_INVISIBLE, '');
  const found = plain.match(NOT_FOR_OUR_STUDENTS);
  if (!found) return null;
  const word = found[0];
  // the suggestion: "graduate" -> "Undergraduate", the other words taken out
  const everyMatch = new RegExp(NOT_FOR_OUR_STUDENTS.source, 'gi');
  const suggestion = plain
    .replace(NEW_GRAD, '')
    .replace(everyMatch, (match) => (/^grad/i.test(match) ? 'Undergraduate' : ''))
    .replace(/\(\s*\)|\[\s*\]/g, '')            // brackets left empty
    .replace(/\s+([,)\]])/g, '$1').replace(/\s+/g, ' ')
    .replace(/^[\s,;:/&+-]+|[\s,;:/&+(-]+$/g, '')   // leftover punctuation at the ends
    .trim();
  const ok = suggestion !== '' && suggestion.toLowerCase() !== plain.toLowerCase() && !NOT_FOR_OUR_STUDENTS.test(suggestion);
  return `The title can't say "${word}": it reads as a job for graduate students, and ScoutSearch only lists jobs for ` +
    `high school and college undergraduate students.${ok ? ` If it's for them, try "${suggestion}".` : ''}`;
}


// ---------- programs that charge students (decision D15) ----------

// "no fee", "no cost", "free of charge", "without a fee": saying it does NOT cost money
const SAYS_FREE = /\b(?:no|zero|without(?:\s+an?)?|free\s+of|never\s+an?)\s+(?:[\w-]+\s+)?(?:fees?|costs?|charges?|tuition|deposits?)\b/gi;
const COSTS_MONEY = [
  /\bcosts?\s*(?:is\s+|of\s+)?(?:\$|usd\s*)?\d/i,             // "costs $500", "cost 500", "cost of $200"
  /\b(?:tuition|deposits?|fees?)\b/i,                        // "tuition $2,000", "$50 fee", "program fee"
  /\b(?:you|students?|participants?|families)\s+(?:must\s+|will\s+|need\s+to\s+)?pay\b/i,   // "students pay $300"
  /\$\s?[\d,]+(?:\.\d+)?\s+to\s+(?:attend|join|apply|enroll|participate|register)\b/i,       // "$300 to attend"
  /\bwe\s+charge\b/i,
];
// true if a pay line says students pay (a program that costs money). Employers can't post those:
// a pay line like that is a 400 (the PM's call). "Free", "$25/hr", "Stipend $3,000", "No fees"
// and "No cost to students" are fine
export function costsMoney(payText: unknown): boolean {
  if (typeof payText !== 'string') return false;
  const text = payText.replace(SAYS_FREE, ' ');
  return COSTS_MONEY.some((rule) => rule.test(text));
}


// ---------- ready to send for review (the full check, decision D16) ----------

// Is a listing ready for an admin to read? row = the listing as it would be saved (what's saved now
// with the changes on top). Gives back a problem (the first one, for a 400) or null.
//   - every field passes readListingFields again, as if it were new (so an old draft made before
//     these rules, or a deadline that has passed since, is caught here)
//   - the core fields are there: title, type, who it's for, description, paid, apply link
//   - a minimum age when it's for high schoolers (work-permit rules: the FDE and PM)
//   - no contract jobs for high schoolers (contractor gigs aimed at minors: a common scam, and a
//     labor-law problem, decision D15)
//   - no pay line that says it costs money (D15)
export function listingReadyProblem(row: Row): Problem | null {
  const read = readListingFields(pickListingFields(row), null);
  if ('problem' in read) return read;
  const given = (key: string) => row[key] !== null && row[key] !== undefined && row[key] !== '';
  const missing: [string, string][] = [
    ['type', 'Pick a type (internship, co-op, research, or program) before sending it for review'],
    ['level', 'Say who it\'s for (high school, college, or both) before sending it for review'],
    ['description', 'Add a description before sending it for review'],
    ['paid', 'Say whether it\'s paid before sending it for review'],
    ['apply_url', 'Add an apply link before sending it for review. No website? A free Google Form or Microsoft Form link works'],
  ];
  for (const [field, problem] of missing) if (!given(field)) return { problem, field };
  const forHighSchool = row.level === 'high-school' || row.level === 'both';
  if (forHighSchool && !given('min_age')) {
    return { problem: 'Add a minimum age: high school students need one (work permits and child labor rules)', field: 'min_age' };
  }
  if (forHighSchool && row.employment_type === 'contract') {
    return { problem: 'Contract jobs can\'t be posted for high school students. Pick full-time or part-time, or make it college only', field: 'employment_type' };
  }
  if (costsMoney(row.pay_text)) {
    return { problem: 'ScoutSearch doesn\'t list programs that charge students. Take out what it costs', field: 'pay_text' };
  }
  return null;
}


// ---------- what changed since the last approval ----------

// two saved values are the same (null and missing are both "empty"; 25 and 25.00 are the same amount)
function sameValue(a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (JSON.stringify(x) === JSON.stringify(y)) return true;
  const isAmount = (v: unknown) => typeof v === 'number' || (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)));
  return isAmount(x) && isAmount(y) && Number(x) === Number(y);
}

// The fields of a listing that differ from the copy an admin approved last (approved_copy, saved by
// review_job's approve and by an admin's own edit: employer-portal.sql step 13). [] if it was never
// approved (no copy). The employer's dashboard and the admin queue use it to say what changed
export function changedFields(job: Row, approvedCopy: unknown): string[] {
  if (!approvedCopy || typeof approvedCopy !== 'object' || Array.isArray(approvedCopy)) return [];
  const copy = approvedCopy as Row;
  return REVIEWED_FIELDS.filter((field) => !sameValue(job[field], copy[field]));
}


// ---------- contact details in text students will read ----------
// Text students see (a company's About, headquarters and industry, and every text field of a
// listing) can't hold an email address, a phone number, or a web link (decision D15, and the
// security review of the Privacy Policy, which promises it). Many students are under 18: they reach
// an employer through the Apply link on a listing (which an admin checks), never through private
// contact details typed into the text. The company's website has its own box, checked on its own.
// Careful NOT to catch ordinary writing: "Node.js", "B.S.", "a.m.", "2026-2027", "$25/hr", ZIP
// codes, "ASP.NET", "socket.io" all pass (listing-rules.test.ts checks them). Disguised ones ("name
// at gmail dot com") aren't caught here: they're flagged for the admin (listingFlags below).
export type ContactDetail = { kind: 'email' | 'phone' | 'link'; found: string };

// someone@somewhere.something
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
// anything starting with http://, https:// or www.
const WEB_ADDRESS = /(?<![\p{L}\p{N}])(?:https?:\/\/|www\.)\S+/iu;
// the endings a bare web address like "bakery.com" can have. Common ones, the link shorteners'
// (bit.ly, t.co, goo.gl, is.gd, rb.gy, shorturl.at, tiny.cc), link pages and forms (linktr.ee,
// forms.gle), and countries scam links often use (the security review, note 9). Not "js" (Node.js),
// "s" (B.S.) or "m" (a.m.): those are never endings
const ENDINGS = [
  'com', 'org', 'net', 'edu', 'gov', 'mil', 'io', 'co', 'us', 'uk', 'ca', 'info', 'biz', 'me', 'ly', 'app', 'dev', 'ai', 'gg', 'tv',
  'xyz', 'site', 'online', 'store', 'shop', 'page', 'link', 'club', 'live', 'tech', 'website', 'space', 'blog', 'news', 'cc', 'gl',
  'gle', 'gd', 'gy', 'at', 'to', 'fm', 'ws', 'bio', 'ink', 'ee', 'ru', 'tk', 'in', 'cn', 'de', 'fr', 'au', 'nz', 'br', 'jp', 'it',
  'es', 'nl', 'se', 'ch', 'kr', 'mx', 'za', 'ng', 'ph', 'pk', 'eu', 'ml', 'ga', 'cf', 'gq', 'top', 'icu', 'click', 'buzz', 'work',
  'life', 'world', 'email',
];
// words joined by dots, ending in one of the endings, in any case ("BAKERY.COM" and "Bakery.Com" too)
const BARE_ADDRESS = new RegExp(
  `(?<![\\p{L}\\p{N}@.-])(?:[\\p{L}\\p{N}-]+\\.)+(${ENDINGS.join('|')})(?![\\p{L}\\p{N}-])(?:\\/\\S*)?`, 'giu');
// An ending written like a word that starts a sentence ("We're hiring.In this role", "summer.To
// apply": a missing space after a full stop) isn't counted, except these, which are always a link
// ("Bakery.Com")
const ALWAYS_LINK_ENDINGS = new Set(['com', 'org', 'net', 'edu', 'gov']);
// names that look like web addresses but are words: tech names and degrees
const NOT_ADDRESSES = /\b(?:asp|ado|vb)\.net\b|\b(?:socket|draw)\.io\b|\b[bm]\.(?:tech|com)\b/giu;
// a phone number's separators: a space, dot, dash or slash, with spaces around it or not
// ("617-555-0134", "617 - 555 - 0134", "617/555/0134")
const SEP = '\\s*[-./–—]?\\s*';
// a US phone number: 10 digits (an area code), maybe with a 1 or +1 in front, and separators or
// brackets between the groups: (617) 555-0134, 617.555.0134, +1 617 555 0134.
// 10 digits, so a year range (2026-2027, 8 digits) or a ZIP code (5) is never one
const US_PHONE = new RegExp(`(?<![\\p{L}\\p{N}$])(?:\\+?1${SEP})?\\(?\\d{3}\\)?${SEP}\\d{3}${SEP}\\d{4}(?![\\p{L}\\p{N}])`, 'u');
// any other country's: a + and at least 9 digits
const OTHER_PHONE = /(?<![\p{L}\p{N}])\+\d[\d\s().\/-]{7,18}\d(?![\p{L}\p{N}])/u;

// the first bare web address in a text, or null
function findBareAddress(text: string): string | null {
  for (const match of text.matchAll(BARE_ADDRESS)) {
    const ending = match[1]!;
    // small letters or all capitals: a link. Written Like A Word: only the always-link endings
    if (ending === ending.toLowerCase() || ending === ending.toUpperCase() || ALWAYS_LINK_ENDINGS.has(ending.toLowerCase())) {
      return match[0];
    }
  }
  return null;
}

// The first email address, web link, or phone number in a text, or null if there's none
export function findContactDetails(text: string): ContactDetail | null {
  // looked for in a copy with invisible characters taken out and look-alike letters made plain
  // (NFKC turns "ｂａｋｅｒｙ．ｃｏｍ" into "bakery.com"), so neither can hide one
  const plain = text.normalize('NFKC').replace(ALL_INVISIBLE, '');
  const email = plain.match(EMAIL);
  if (email) return { kind: 'email', found: email[0] };
  const web = plain.match(WEB_ADDRESS);
  if (web) return { kind: 'link', found: web[0] };
  // (the words that only look like addresses are taken out of this copy first: "ASP.NET" -> "ASP NET")
  const bare = findBareAddress(plain.replace(NOT_ADDRESSES, (name) => name.replace('.', ' ')));
  if (bare) return { kind: 'link', found: bare };
  const phone = plain.match(US_PHONE) ?? plain.match(OTHER_PHONE);
  if (phone) return { kind: 'phone', found: phone[0] };
  return null;
}

// The message for a 400 when a box has contact details in it, or null if it has none.
// label: the box's name as the page shows it ("About"). linkBox: where a link goes instead
// ("the Website box" on the company profile, "the Apply link box" on a listing)
export function contactDetailsProblem(text: string, label: string, linkBox: string): string | null {
  const detail = findContactDetails(text);
  if (!detail) return null;
  if (detail.kind === 'link') return `${label} can't include a web link (${detail.found}). Put it in ${linkBox} instead`;
  const what = detail.kind === 'email' ? 'an email address' : 'a phone number';
  return `${label} can't include ${what} (${detail.found}). Students reach you through the Apply link on your listings`;
}


// ---------- flags for the admin (never a "no" by themselves) ----------
// Things an admin should look at before approving a listing. A flag never blocks anything
// (decisions D14, D15): it's a plain sentence on the admin's review page.

// scam phrases (the security review's list): money asks, personal details, off-site chat apps
const SCAM_PHRASES: [RegExp, string][] = [
  [/\b(?:fees?|(?<!direct\s)deposits?)\b/i, 'mentions a fee or a deposit'],
  [/\bgift\s*cards?\b/i, 'mentions gift cards'],
  [/\b(?:wire\s+(?:transfer|money)|zelle|venmo|cash\s*app|paypal|bitcoin|crypto(?:currency)?|western\s+union|moneygram)\b/i,
    'mentions a way of sending money (wire, Zelle, Venmo, Cash App, crypto...)'],
  [/\b(?:ssn|social\s+security(?:\s+number)?)\b/i, 'mentions a Social Security number'],
  [/\b(?:bank\s+(?:account|details|info(?:rmation)?|routing)|routing\s+number|account\s+number|credit\s+card|debit\s+card|card\s+number)\b/i,
    'mentions bank or card details'],
  [/\b(?:driver'?s\s+licen[cs]e|passport|id\s+number|photo\s+id|state\s+id)\b/i, 'mentions ID documents or ID numbers'],
  [/\b(?:whats\s*app|telegram|snapchat|kik|wechat|text\s+me|dm\s+me|message\s+me)\b|\b(?:on|via|over|through)\s+signal\b|\bsignal\s+app\b/i,
    'asks students to talk on a chat app or by text'],
];
// contact details written so a filter misses them ("pat at gmail dot com", "(at)", "[dot]")
const DISGUISED = /\(\s*(?:at|dot)\s*\)|\[\s*(?:at|dot)\s*\]|\{\s*(?:at|dot)\s*\}|\b[\w.+-]+\s+at\s+[\w-]+\s+dot\s+[a-z]{2,}\b|\b(?:gmail|yahoo|hotmail|outlook|icloud|aol|protonmail)\b/i;
// online form sites (D14: fine for a bakery with no website, but an admin checks who made the form)
const FORM_SITES = ['forms.gle', 'forms.office.com', 'forms.microsoft.com', 'typeform.com', 'jotform.com'];
const isFormLink = (url: URL) => onSite(url.hostname, FORM_SITES) || (url.hostname === 'docs.google.com' && url.pathname.startsWith('/forms'));

// the part of a web address an organization owns: "jobs.bakery.com" -> "bakery.com",
// "www.bakery.co.uk" -> "bakery.co.uk" (a rough rule: good enough for a flag)
function ownedPart(host: string): string {
  const parts = host.toLowerCase().replace(/^www\./, '').split('.');
  const secondLevel = parts.length >= 3 && parts.at(-1)!.length === 2 && ['co', 'com', 'ac', 'org', 'net', 'gov', 'edu'].includes(parts.at(-2)!);
  return parts.slice(secondLevel ? -3 : -2).join('.');
}

const parseUrl = (value: unknown) => {
  try { return typeof value === 'string' ? new URL(value) : null; } catch { return null; }
};

// The flags for one listing. job = the listing's fields; companyWebsite = the company profile's
// website (or null). Gives back plain sentences, [] when nothing stands out
export function listingFlags(job: Row, companyWebsite: string | null = null): string[] {
  const flags: string[] = [];
  const texts = LISTING_TEXT_FIELDS.flatMap((field) => {
    const value = job[field];
    return (Array.isArray(value) ? value : [value]).filter((item): item is string => typeof item === 'string').map((text) => ({ field, text }));
  });
  for (const [rule, says] of SCAM_PHRASES) {
    const hit = texts.find(({ text }) => rule.test(text));
    if (hit) flags.push(`${LISTING_LABELS[hit.field]} ${says}: "${hit.text.match(rule)![0]}"`);
  }
  const hidden = texts.find(({ text }) => DISGUISED.test(text));
  if (hidden) flags.push(`${LISTING_LABELS[hidden.field]} may hide an email address or a link: "${hidden.text.match(DISGUISED)![0]}"`);
  if ((job.level === 'high-school' || job.level === 'both') && job.paid !== true) {
    flags.push(job.paid === false
      ? 'Unpaid, and for high school students: check it follows child labor and pay laws'
      : 'For high school students, and it doesn\'t say whether it\'s paid');
  }
  const apply = parseUrl(job.apply_url);
  if (apply && isFormLink(apply)) flags.push(`The apply link is an online form (${apply.hostname}): check who made it`);
  const website = parseUrl(companyWebsite);
  if (apply && website && !isFormLink(apply) && ownedPart(apply.hostname) !== ownedPart(website.hostname)) {
    flags.push(`The apply link (${apply.hostname}) isn't on the company's website (${website.hostname}): check it belongs to them`);
  }
  return flags;
}

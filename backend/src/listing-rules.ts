// listing-rules.ts: the rules for what an employer may type into a listing (and their company
// profile), as plain functions with no database and no routes, so they're easy to test on their own
// (listing-rules.test.ts) and every route uses the same ones.
//
// Moved here from jobs.ts on 2026-12-05 (the employer portal, decision D27): Anthony's readJobFields
// and the text cleaners, word for word, with his tests (they were route tests in routes.test.ts).
// His JB5 routes in jobs.ts (POST /api/jobs, PATCH, close, DELETE, /mine) were removed in the same
// change: employers will post through /api/employer instead (employer.ts), and these rules come with
// them. The new listing rules (no emails, phone numbers or links in the text; apply link rules;
// flags for the admin) are added here in a later step (package P5).
// No imports from routes or db.ts on purpose: this file must stay "pure"
// the title rule employer posts are checked against (the same list as jobs.sql step 5)
import { NOT_FOR_OUR_STUDENTS } from './job-sources/shared.js';

// the values each field allows: the same lists as the checks in backend/sql/jobs.sql.
// (jobs.ts's filters use these same lists, so a new type only has to be added here)
export const TYPES = ['internship', 'co-op', 'research', 'program'];
export const LEVELS = ['high-school', 'college', 'both'];
export const SETTINGS = ['remote', 'hybrid', 'on-site'];

// today as YYYY-MM-DD, in Boston time (where our students are).
// 'en-CA' just happens to write dates as YYYY-MM-DD. without timeZone it would use whatever
// clock the server runs on, and servers often run on UTC, which turns into "tomorrow"
// at 7pm Boston time and would hide jobs due today too early.
export function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

// the longest text each field may have (letters). Longer than anyone types on purpose,
// short enough that nobody can fill the database with one huge listing
const MOST_LETTERS: Record<string, number> = { title: 150, location: 200, pay_text: 100, description: 5000 };
const MOST_REQUIREMENTS = 20;
const REQUIREMENT_LETTERS = 300;
// 500: the same limit as a tracker card's link (applications.sql). Students save a job's
// apply_url onto their tracker, so a longer one could never be saved there
const MOST_URL_LETTERS = 500;
// how many jobs one employer can have showing or waiting (open + pending). Closed ones don't
// count, so closing an old job frees a place. It's a soft limit: two posts sent at the exact
// same moment could both get in, which is fine (it only stops one account posting thousands).
// (Anthony's caps from JB5. Nothing uses them right now: posting comes back in employer.ts later,
// package P8, which adds "at most 3 waiting for review" for employers who aren't verified yet)
export const MOST_ACTIVE_JOBS_PER_EMPLOYER = 100;
// and in total, closed ones too, so nobody can fill the database by posting and closing over and over
export const MOST_JOBS_PER_EMPLOYER = 500;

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

// the fields an employer may fill in. Everything else is the server's to decide
export const JOB_FIELDS = ['title', 'type', 'level', 'location', 'pay_text', 'description', 'setting', 'paid', 'deadline', 'requirements', 'apply_url'];

// Reads the job fields out of a request body and checks each one.
// partial = false (POST): title, type and level are required.
// partial = true (PATCH): only the fields that are in the body are checked and changed.
// For the optional fields, null (or "") empties them.
// Gives back { fields } (only the allowed fields, cleaned up) or { problem } (a message for a 400).
// Anything else in the body (status, source, posted_by, organization, id...) is ignored.
export function readJobFields(body: unknown, partial: boolean): { fields: Record<string, unknown> } | { problem: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { problem: 'Send the job as { title, type, level, ... }' };
  }
  const input = body as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  // Object.hasOwn: only the body's own fields, never something inherited like "constructor"
  const has = (key: string) => Object.hasOwn(input, key) && input[key] !== undefined;

  // first, text the database couldn't store (see brokenText), in any field we'd save
  for (const key of JOB_FIELDS) {
    const value = input[key];
    const texts = Array.isArray(value) ? value : [value];
    if (texts.some((text) => typeof text === 'string' && brokenText(text))) {
      return { problem: `${key} has a character we can't save. Try typing it again` };
    }
  }

  // title: required when posting
  if (has('title') || !partial) {
    const title = typeof input.title === 'string' ? oneLine(input.title) : '';
    if (title === '') return { problem: 'A title is required' };
    if (letters(title) > MOST_LETTERS.title!) return { problem: `The title can be at most ${MOST_LETTERS.title} letters` };
    // the same rule as jobs.sql step 5 (the database refuses these titles too, but this way the
    // employer gets a clear message instead of a "server error")
    if (NOT_FOR_OUR_STUDENTS.test(title.replace(ALL_INVISIBLE, ''))) {
      return { problem: 'ScoutSearch only lists jobs for high school and undergraduate students' };
    }
    fields.title = title;
  }

  // type and level: required when posting, one of the allowed values
  for (const [key, allowed] of [['type', TYPES], ['level', LEVELS]] as const) {
    if (has(key) || !partial) {
      const value = input[key];
      if (typeof value !== 'string' || !allowed.includes(value)) {
        return { problem: `${key} has to be one of: ${allowed.join(', ')}` };
      }
      fields[key] = value;
    }
  }

  // location and pay_text: optional, one line of text
  for (const key of ['location', 'pay_text']) {
    if (!has(key)) continue;
    const value = input[key];
    if (value === null) { fields[key] = null; continue; }
    if (typeof value !== 'string') return { problem: `${key} has to be text` };
    const text = oneLine(value);
    if (letters(text) > MOST_LETTERS[key]!) return { problem: `${key} can be at most ${MOST_LETTERS[key]} letters` };
    fields[key] = text === '' ? null : text;
  }

  // description: optional, can have several lines (so it isn't squashed into one line).
  // the frontend shows it as plain text, never as HTML (plans.md), so tags in it can't run
  if (has('description')) {
    const value = input.description;
    if (value === null) {
      fields.description = null;
    } else {
      if (typeof value !== 'string') return { problem: 'description has to be text' };
      const text = manyLines(value);
      if (letters(text) > MOST_LETTERS.description!) return { problem: `description can be at most ${MOST_LETTERS.description} letters` };
      fields.description = text === '' ? null : text;
    }
  }

  // setting: optional, remote / hybrid / on-site. "" (a form's empty choice) empties it too
  if (has('setting')) {
    const value = input.setting === '' ? null : input.setting;
    if (value !== null && (typeof value !== 'string' || !SETTINGS.includes(value))) {
      return { problem: `setting has to be one of: ${SETTINGS.join(', ')}` };
    }
    fields.setting = value;
  }

  // paid: optional, true or false. "" empties it, like setting
  if (has('paid')) {
    const value = input.paid === '' ? null : input.paid;
    if (value !== null && typeof value !== 'boolean') return { problem: 'paid has to be true or false' };
    fields.paid = value;
  }

  // deadline: optional, a real date. When posting, not one that's already passed.
  // (not checked when changing a job: an edit form sends every field back, and a job whose
  // deadline passed should still be editable. A past deadline just hides it from the lists)
  // (YYYY-MM-DD strings sort like dates, so < works)
  if (has('deadline')) {
    const value = input.deadline;
    if (value === null || value === '') {
      fields.deadline = null;
    } else {
      if (typeof value !== 'string' || !isRealDate(value)) return { problem: 'deadline has to be a date like 2027-03-01' };
      if (!partial && value < today()) return { problem: 'The deadline has already passed' };
      fields.deadline = value;
    }
  }

  // requirements: optional list of short texts. blanks are dropped
  if (has('requirements')) {
    const value = input.requirements;
    if (value === null) {
      fields.requirements = [];
    } else {
      if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
        return { problem: 'requirements has to be a list of text' };
      }
      const list = (value as string[]).map(oneLine).filter((item) => item !== '');
      if (list.length > MOST_REQUIREMENTS) return { problem: `You can list at most ${MOST_REQUIREMENTS} requirements` };
      if (list.some((item) => letters(item) > REQUIREMENT_LETTERS)) {
        return { problem: `A requirement can be at most ${REQUIREMENT_LETTERS} letters` };
      }
      fields.requirements = list;
    }
  }

  // apply_url: optional, and only a normal web link. the frontend opens it in a new tab, and a
  // "javascript:..." link would run code on our site instead (jobs.sql step 3 checks this too)
  if (has('apply_url')) {
    const value = input.apply_url;
    if (value === null || value === '') {
      fields.apply_url = null;
    } else {
      if (typeof value !== 'string') return { problem: 'apply_url has to be a web address' };
      const text = value.trim();
      // no spaces or invisible/control characters inside it (the tracker refuses links with
      // spaces too), then it has to be a real http(s) address
      let url: URL | null = null;
      if (!/[\s\p{C}]/u.test(text)) {
        try { url = new URL(text); } catch { /* not a web address at all: handled just below */ }
      }
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        return { problem: 'apply_url has to be a web address starting with https:// or http://' };
      }
      // url.href is the address written the standard way (e.g. a typed "HTTPS://Acme.com"
      // becomes "https://acme.com/"), so that's what we save. Its length is checked after,
      // because writing it the standard way can make it longer
      if (letters(url.href) > MOST_URL_LETTERS) {
        return { problem: `apply_url can be at most ${MOST_URL_LETTERS} letters` };
      }
      fields.apply_url = url.href;
    }
  }

  if (partial && Object.keys(fields).length === 0) {
    return { problem: 'Nothing to change' };
  }
  return { fields };
}


// ---------- contact details in text students will read ----------
// Text students see (a company's About, headquarters and industry now; every listing field later,
// package P5) can't hold an email address, a phone number, or a web link (decision D15, and the
// security review of the Privacy Policy, which promises it). Many students are under 18: they reach
// an employer through the Apply link on a listing (which an admin checks), never through private
// contact details typed into the text. The company's website has its own box, checked on its own.
// Careful NOT to catch ordinary writing: "Node.js", "B.S.", "a.m.", "2026-2027", "$25/hr" and ZIP
// codes all pass (listing-rules.test.ts checks them). Disguised ones ("name at gmail dot com")
// aren't caught here: the admin flags in P5 look for those.
export type ContactDetail = { kind: 'email' | 'phone' | 'link'; found: string };

// someone@somewhere.something
const EMAIL = /[\p{L}\p{N}._%+-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u;
// anything starting with http://, https:// or www.
const WEB_ADDRESS = /(?<![\p{L}\p{N}])(?:https?:\/\/|www\.)\S+/iu;
// a bare web address like "bakery.com" or "bit.ly/abc": words joined by dots, ending in one of
// these endings. The ending must be typed in small letters, so "ASP.NET" is a word, not a link,
// and "js" (Node.js), "S" (B.S.) and "m" (a.m.) aren't endings at all
// (the endings include the link shorteners': bit.ly, t.co, goo.gl, is.gd, rb.gy, shorturl.at, tiny.cc)
const BARE_ADDRESS = /(?<![\p{L}\p{N}@.-])(?:[\p{L}\p{N}-]+\.)+(?:com|org|net|edu|gov|mil|io|co|us|uk|ca|info|biz|me|ly|app|dev|ai|gg|tv|xyz|site|online|store|shop|page|link|club|live|tech|website|space|blog|news|cc|gl|gd|gy|at|to|fm|ws|bio|ink)(?![\p{L}\p{N}-])(?:\/\S*)?/u;
// a US phone number: 10 digits (an area code), maybe with a 1 or +1 in front, and spaces, dots,
// dashes or brackets between the groups: (617) 555-0134, 617.555.0134, +1 617 555 0134.
// 10 digits, so a year range (2026-2027, 8 digits) or a ZIP code (5) is never one
const US_PHONE = /(?<![\p{L}\p{N}$])(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?![\p{L}\p{N}])/u;
// any other country's: a + and at least 9 digits
const OTHER_PHONE = /(?<![\p{L}\p{N}])\+\d[\d\s().-]{7,18}\d(?![\p{L}\p{N}])/u;

// The first email address, web link, or phone number in a text, or null if there's none
export function findContactDetails(text: string): ContactDetail | null {
  // looked for in a copy with invisible characters taken out and look-alike letters made plain
  // (NFKC turns "ｂａｋｅｒｙ．ｃｏｍ" into "bakery.com"), so neither can hide one
  const plain = text.normalize('NFKC').replace(ALL_INVISIBLE, '');
  const email = plain.match(EMAIL);
  if (email) return { kind: 'email', found: email[0] };
  const link = plain.match(WEB_ADDRESS) ?? plain.match(BARE_ADDRESS);
  if (link) return { kind: 'link', found: link[0] };
  const phone = plain.match(US_PHONE) ?? plain.match(OTHER_PHONE);
  if (phone) return { kind: 'phone', found: phone[0] };
  return null;
}

// The message for a 400 when a box has contact details in it, or null if it has none.
// label: the box's name as the page shows it ("About"). linkBox: where a link goes instead
// ("the Website box" on the company profile, "Apply link" on a listing)
export function contactDetailsProblem(text: string, label: string, linkBox: string): string | null {
  const detail = findContactDetails(text);
  if (!detail) return null;
  if (detail.kind === 'link') return `${label} can't include a web link (${detail.found}). Put it in ${linkBox} instead`;
  const what = detail.kind === 'email' ? 'an email address' : 'a phone number';
  return `${label} can't include ${what} (${detail.found}). Students reach you through the Apply link on your listings`;
}

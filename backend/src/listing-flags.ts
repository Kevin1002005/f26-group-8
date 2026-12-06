// listing-flags.ts: "flags" for the admin page. A flag is a plain sentence pointing at something an
// admin should look at by hand before approving an employer's listing (GET /api/admin/jobs in
// admin.ts): words scammers use, contact details written in disguise, pay a high schooler's listing
// should state, where the Apply link really goes, a young minimum age.
// A flag NEVER blocks anything (decisions D14 and D15 in docs/employer-portal/20-decisions-v2.md):
// the admin reads the listing and decides. An honest listing can have a flag or two, and that's
// fine. The point is that nothing worrying slips past without someone reading it.
//
// Package P7 (2026-12-05). Also here, because the admin page uses them too:
//   - the helpers for websites and email addresses (moved from admin.ts, which uses them for the
//     company flags too, so both always agree on what "the same site" means), and hiddenName
//     (an address like bakery.com.evil.io)
//   - sameNameKey: company names that look the same (for the company flags in admin.ts)
//   - changedFields: which listing fields changed since the last approval
//
// Pure functions, no database and no routes (like listing-rules.ts), so listing-flags.test.ts can
// check each flag on its own.
// ALL_INVISIBLE: invisible characters (zero-width spaces...). findContactDetails: emails, links and
// phone numbers in text (both from listing-rules.ts)
import { ALL_INVISIBLE, findContactDetails } from './listing-rules.js';


// ---------- websites and email addresses ----------

// email services anyone can sign up for, free. A login email at one of these doesn't show that the
// person works at the organization, so the admin checks it another way (decision C2: a flag, not a no)
export const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'aol.com', 'proton.me', 'protonmail.com', 'gmx.com', 'mail.com',
]);

// the domain of an email address: "Pat@Bakery.com" -> "bakery.com". '' if it isn't one
export function emailDomain(email: string | null | undefined): string {
  if (!email || !email.includes('@')) return '';
  return email.slice(email.lastIndexOf('@') + 1).trim().toLowerCase().replace(/\.$/, '');
}

// the domain of a website: "https://www.Bakery.com/about" -> "bakery.com". '' if it isn't one
export function websiteDomain(website: string | null | undefined): string {
  if (!website) return '';
  try {
    return new URL(website).hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

// do two domains belong to the same site? The same domain, or one inside the other
// (pat@cs.school.edu with https://school.edu/cs, or jobs@bakery.com with https://shop.bakery.com)
export function sameSite(a: string, b: string): boolean {
  return a === b || a.endsWith('.' + b) || b.endsWith('.' + a);
}

// Endings that mean "this is where a site's name ends" (.com, .org...). One in the MIDDLE of an
// address, like bakery.com.evil.io, is an old trick: people read "bakery.com" and stop, but the site
// it really goes to is evil.io (the security review of P4, B3).
// Not .co, .us or other country endings: addresses like "bakery.co.uk" or "jobs.us.acme.com" are normal
const NAME_ENDINGS = new Set(['com', 'org', 'net', 'edu', 'gov', 'mil', 'info', 'biz']);

// Gives back { looksLike, really } when an address hides another name inside it:
//   "bakery.com.evil.io" -> { looksLike: 'bakery.com', really: 'evil.io' }
// or null when it doesn't. A country's own two-letter ending right after one is normal
// ("bakery.com.au", "school.edu.au"), so those aren't flagged
export function hiddenName(host: string): { looksLike: string; really: string } | null {
  const labels = host.toLowerCase().replace(/\.$/, '').split('.');
  // (from the second part on: an address can't hide a name before its first part, and the last
  // part is the address's real ending)
  for (let i = 1; i < labels.length - 1; i++) {
    if (!NAME_ENDINGS.has(labels[i]!)) continue;
    const rest = labels.slice(i + 1);
    if (rest.length === 1 && /^[a-z]{2}$/.test(rest[0]!)) continue;
    return { looksLike: labels.slice(0, i + 1).join('.'), really: rest.join('.') };
  }
  return null;
}


// ---------- company names that look the same ----------

// Letters from other alphabets that look like Latin ones, and the Latin letter each looks like.
// Capitals and small letters separately, because some only look alike in one of them (a capital
// Greek "Η" looks like H, its small "η" like n). Not every look-alike in Unicode: the common ones,
// which is what someone copying a name would reach for (the security review of P4, B3)
const LOOK_ALIKE_LETTERS: Record<string, string> = {
  // Cyrillic capitals, then small letters
  'А': 'A', 'В': 'B', 'Е': 'E', 'Ё': 'E', 'К': 'K', 'М': 'M', 'Н': 'H', 'О': 'O', 'Р': 'P', 'С': 'C', 'Т': 'T',
  'У': 'Y', 'Х': 'X', 'Ѕ': 'S', 'І': 'I', 'Ј': 'J', 'Ү': 'Y', 'Һ': 'H', 'Ԛ': 'Q', 'Ԝ': 'W', 'Ӏ': 'I',
  'а': 'a', 'в': 'b', 'е': 'e', 'ё': 'e', 'к': 'k', 'м': 'm', 'н': 'h', 'о': 'o', 'р': 'p', 'с': 'c', 'т': 't',
  'у': 'y', 'х': 'x', 'ѕ': 's', 'і': 'i', 'ј': 'j', 'ү': 'y', 'һ': 'h', 'ԁ': 'd', 'ԛ': 'q', 'ԝ': 'w', 'ӏ': 'l',
  // Greek capitals, then small letters
  'Α': 'A', 'Β': 'B', 'Ε': 'E', 'Ζ': 'Z', 'Η': 'H', 'Ι': 'I', 'Κ': 'K', 'Μ': 'M', 'Ν': 'N', 'Ο': 'O', 'Ρ': 'P',
  'Τ': 'T', 'Υ': 'Y', 'Χ': 'X',
  'α': 'a', 'γ': 'y', 'ε': 'e', 'η': 'n', 'ι': 'i', 'κ': 'k', 'ν': 'v', 'ο': 'o', 'ρ': 'p', 'τ': 't', 'υ': 'u', 'χ': 'x',
};

// A company name written so that names that LOOK the same compare as the same (a "skeleton"):
// NFKC turns fancy and full-width letters ("Ａｃｍｅ", "𝐀𝐜𝐦𝐞") into plain ones, invisible characters
// are removed, look-alike letters from other alphabets become the Latin ones they look like
// (an all-Cyrillic "Асме" becomes "acme"), then small letters and single spaces.
// "  ACME   Bakery" and "Acme Bakery" -> "acme bakery". '' for no name.
// Only for the "same name as a verified employer" flag (admin.ts): never shown, never saved
export function sameNameKey(name: string | null | undefined): string {
  if (!name) return '';
  const plain = name.normalize('NFKC').replace(ALL_INVISIBLE, '');
  const latin = Array.from(plain, (letter) => LOOK_ALIKE_LETTERS[letter] ?? letter).join('');
  return latin.toLowerCase().replace(/\s+/g, ' ').trim();
}


// ---------- the listing's text ----------

type Listing = Record<string, unknown>;

// every box an employer types words into, with its name as the admin page says it
const TEXT_BOXES: [string, string][] = [
  ['title', 'Title'], ['description', 'Description'], ['requirements', 'Requirements'],
  ['responsibilities', 'Responsibilities'], ['skills', 'Skills'], ['benefits', 'Benefits'], ['pay_text', 'Pay'],
  ['schedule', 'Schedule'], ['apply_instructions', 'How to apply'], ['department', 'Department'],
  ['location', 'Location'], ['coop_term', 'Co-op term'], ['eligible_majors', 'Majors'],
];

// Every piece of text in a listing, with the box it's in: [box, text]. Lists (requirements...) give
// one piece per line. Each piece is written plainly first: NFKC turns look-alike letters into plain
// ones ("Ｚｅｌｌｅ" -> "Zelle"), and invisible characters are removed ("Z​elle" -> "Zelle"), so
// neither trick can hide a word from the patterns below
function textsOf(job: Listing): [string, string][] {
  const texts: [string, string][] = [];
  for (const [field, box] of TEXT_BOXES) {
    const value = job[field];
    for (const item of Array.isArray(value) ? value : [value]) {
      if (typeof item === 'string' && item.trim() !== '') texts.push([box, item.normalize('NFKC').replace(ALL_INVISIBLE, '')]);
    }
  }
  return texts;
}

// The first place any of the patterns matches: { found, box }, or null. The boxes are looked at in
// order (title first), so the flag names the first box with the problem
function firstMatch(texts: [string, string][], patterns: RegExp[]): { found: string; box: string } | null {
  for (const [box, text] of texts) {
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match) return { found: match[0], box };
    }
  }
  return null;
}

// what was found, on one line and at most 60 letters, to quote in a flag
function quote(found: string): string {
  const line = found.replace(/\s+/g, ' ').trim();
  const letters = Array.from(line);
  return letters.length > 60 ? letters.slice(0, 60).join('') + '...' : line;
}

// The words and patterns each kind of flag looks for. They're kept simple on purpose: a flag that
// shows up on an honest listing costs the admin a few seconds, a missed scam costs a student much
// more. Each one is careful not to catch ordinary listing words (the tests check these):
//   "direct deposit" (how paychecks arrive), "signal processing", "Microsoft Outlook", "$25/hr"

// asking students for money
const FEE_PATTERNS = [
  /\bfees?\b/i,
  // "direct deposit" is how a paycheck arrives, so it doesn't count
  /(?<!direct[\s-])\bdeposit(?:s|ed|ing)?\b/i,
  /\bstarter\s+kits?\b/i,
  /\bpay\s+(?:for\s+)?(?:your\s+own\s+)?(?:training|registration|equipment|background\s+checks?)\b/i,
  /\bup[- ]?front\s+(?:costs?|payments?)\b/i,
];
// ways of sending money that scams ask for (they can't be taken back)
const MONEY_PATTERNS = [
  /\bgift\s*cards?\b/i,
  /\b(?:itunes|google\s+play|steam|apple)\s+cards?\b/i,
  /\bwir(?:e|ed|ing)\s+(?:transfers?|money|funds|payments?)\b/i,
  /\b(?:western\s+union|moneygram)\b/i,
  /\b(?:zelle|venmo|cash\s?app|crypto|cryptocurrency|cryptocurrencies|bitcoin|btc|ethereum|usdt)\b/i,
  // a Cash App "$cashtag" ("$25/hr" starts with a digit, so it never matches)
  /(?<![\p{L}\p{N}])\$[A-Za-z][A-Za-z0-9_]{1,19}\b/u,
];
// personal details nobody needs just to apply
const PERSONAL_PATTERNS = [
  /\bssns?\b/i,
  /\bsocial\s+security\b/i,
  /\bbank\s+(?:account|details|info(?:rmation)?|login|statements?)\b/i,
  /\b(?:routing|account)\s+numbers?\b/i,
  /\b(?:credit|debit)\s+cards?\b/i,
  /\bcard\s+(?:numbers?|details|info(?:rmation)?)\b/i,
  /\bpassports?\b/i,
  /\bdriver['’]?s?\s+licen[cs]es?\b/i,
  /\b(?:photo|state|government(?:[- ]issued)?)\s+ids?\b/i,
  /\bid\s+(?:numbers?|cards?|photos?|scans?)\b/i,
  /\b(?:date\s+of\s+birth|mother['’]?s\s+maiden\s+name)\b/i,
];
// moving the conversation to a private chat, away from the Apply link an admin checked
const OFF_SITE_PATTERNS = [
  /\bwhats\s?app\b/i,
  /\btelegram\b/i,
  /\bsnap\s?chat\b/i,
  /\b(?:kik|wechat|discord)\b/i,
  /\bsignal\s+(?:app|messenger)\b/i,
  // "on Signal", but not "work on signal processing" (an engineering topic)
  /\b(?:on|via|over)\s+signal\b(?!\s+(?:process|processing|integrity|analysis|chains?|detection|strength|quality|flow|paths?|conditioning|generation|design))/i,
  /\btext\s+(?:me|us)\b/i,
  /\bsend\s+(?:me|us)\s+a\s+(?:text|dm|message)\b/i,
  /\bdm\s+(?:me|us)\b/i,
  /\b(?:message|msg|chat\s+with|add)\s+(?:me|us)\s+on\b/i,
  // a social media @handle (an email address has letters before its @, so it isn't one)
  /(?<![\p{L}\p{N}._%+-])@[A-Za-z0-9_](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?/u,
];
// contact details written so the text rules (listing-rules.ts) don't see them
const DISGUISED_PATTERNS = [
  // "(at)", "[dot]", "{at}"
  /[([{<]\s*(?:at|dot)\s*[)\]}>]/i,
  // "pat at gmail dot com", "pat @ gmail . com"
  /(?:\bat\b|@)\s*[\p{L}\p{N}-]+\s+(?:dot|\.)\s+(?:com|net|org|edu|io|co|us|me|info)\b/iu,
  // "bakery dot com"
  /\bdot\s+(?:com|net|org|edu|io|info|co)\b/i,
  // the name of an email service. (Outlook, Yahoo and AOL only next to ".com": "Microsoft Outlook"
  // is a skill, and a company can be called Yahoo)
  /\b(?:gmail|hotmail|ymail|protonmail|icloud)\b/i,
  /\b(?:yahoo|outlook|aol|proton)\s*(?:\.|dot|\(dot\)|\[dot\])\s*com\b/i,
  // a phone number with gaps: 10 or more digits with only spaces, dots, dashes or brackets between
  // them ("6 1 7 5 5 5 0 1 3 4"). A year range (8 digits) or a ZIP+4 (9) is shorter
  /(?<!\p{N})(?:\p{N}[\s.()-]{0,3}){9,}\p{N}(?!\p{N})/u,
];

// the words for each kind of contact detail findContactDetails finds
const CONTACT_WORDS = { email: 'an email address', phone: 'a phone number', link: 'a web link' } as const;


// ---------- the Apply link ----------

// Is this link a form site (a free form anyone can make)? Gives back the site's name, or null.
// A form is fine for a small business (decision D14 even suggests one), but anyone can make one
// that asks for an SSN, so the admin opens it
function formSite(url: URL): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const isOrInside = (site: string) => host === site || host.endsWith('.' + site);
  if ((host === 'docs.google.com' && url.pathname.startsWith('/forms')) || host === 'forms.gle') return 'Google Forms';
  if (isOrInside('forms.office.com') || isOrInside('forms.microsoft.com')) return 'Microsoft Forms';
  if (isOrInside('typeform.com')) return 'Typeform';
  if (isOrInside('jotform.com')) return 'Jotform';
  return null;
}


// ---------- every flag for one listing ----------

// The flags for one listing: plain sentences for the admin page ([] when nothing stands out).
// job: the listing's row (any of its columns; missing ones count as empty).
// company: the employer's website (from their company profile) and their CONFIRMED login email,
// for "where does the Apply link go?". The business email they typed is never used (nothing proves
// they own it: decision D12)
export function listingFlags(job: Listing, company: { website: string | null; loginEmail: string | null }): string[] {
  const flags: string[] = [];
  const texts = textsOf(job);

  // 1. scam phrases: one flag for each kind, naming the first one found and where
  const fee = firstMatch(texts, FEE_PATTERNS);
  if (fee) flags.push(`Mentions a fee or deposit ("${quote(fee.found)}", in ${fee.box}). A real employer never asks students to pay`);
  const money = firstMatch(texts, MONEY_PATTERNS);
  if (money) flags.push(`Names a way of sending money ("${quote(money.found)}", in ${money.box}), which scams ask for`);
  const personal = firstMatch(texts, PERSONAL_PATTERNS);
  if (personal) flags.push(`Asks about personal details ("${quote(personal.found)}", in ${personal.box}). Students shouldn't share these just to apply`);
  const offSite = firstMatch(texts, OFF_SITE_PATTERNS);
  if (offSite) flags.push(`Points students to a private chat ("${quote(offSite.found)}", in ${offSite.box}). Scams often move to messaging apps`);

  // 2. contact details: disguised ones, and (just in case) plain ones the text rules should have
  // stopped, like in a listing saved before those rules existed
  const disguised = firstMatch(texts, DISGUISED_PATTERNS);
  if (disguised) flags.push(`Looks like contact details written to get past our checks ("${quote(disguised.found)}", in ${disguised.box})`);
  for (const [box, text] of texts) {
    const detail = findContactDetails(text);
    if (detail) {
      flags.push(`Has ${CONTACT_WORDS[detail.kind]} in ${box} ("${quote(detail.found)}"). Students should reach employers only through the Apply link`);
      break;
    }
  }

  // 3. pay, on a listing high schoolers can apply to (minors and pay laws: decision D15)
  if (job.level === 'high-school' || job.level === 'both') {
    const noAmount = !job.pay_text && job.pay_min == null && job.pay_max == null;
    if (job.paid === false) {
      flags.push('Unpaid, and open to high school students: check that\'s allowed for this kind of role');
    } else if (job.paid !== true) {
      flags.push('Doesn\'t say whether it\'s paid, and it\'s open to high school students');
    } else if (noAmount) {
      flags.push('Says it\'s paid but not how much, and it\'s open to high school students');
    }
  }

  // 4. the Apply link: where it really goes
  const link = typeof job.apply_url === 'string' ? job.apply_url.trim() : '';
  let url: URL | null = null;
  try { url = link === '' ? null : new URL(link); } catch { /* not a web address: flagged just below */ }
  if (link === '') {
    flags.push('No Apply link, so students would have no way to apply');
  } else if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
    flags.push('The Apply link isn\'t a web address we can read');
  } else {
    if (url.protocol === 'http:') flags.push('The Apply link starts with http://, not https://, so it isn\'t a secure link');
    const host = url.hostname.toLowerCase().replace(/\.$/, '');
    const form = formSite(url);
    const hidden = hiddenName(host);
    if (form) {
      flags.push(`The Apply link is a ${form} form (${host}), not the company's own site. That's fine for a small organization, but open it and check what it asks for`);
    }
    if (hidden) {
      flags.push(`The Apply link's address (${host}) has "${hidden.looksLike}" inside it, but it really goes to ${hidden.really}: a trick to look like another site`);
    }
    // off the company's website (only when there's a website to compare with, and not when it's
    // already flagged above as a form or a disguised address: one flag is enough).
    // A link at the domain of their CONFIRMED login email counts as theirs too (pat@bakery.com with
    // a Google Maps page as the website, linking to https://bakery.com/jobs). Free email domains don't
    const site = websiteDomain(company.website);
    if (!form && !hidden && site !== '') {
      const linkSite = host.replace(/^www\./, '');
      const email = emailDomain(company.loginEmail);
      const workEmail = email !== '' && !FREE_EMAIL_DOMAINS.has(email) ? email : '';
      if (!sameSite(linkSite, site) && !(workEmail !== '' && sameSite(linkSite, workEmail))) {
        flags.push(`The Apply link goes to ${linkSite}, not the company website's domain (${site})`);
      }
    }
  }

  // 5. a young minimum age: under 16 has stricter work-permit and working-hours rules
  const minAge = job.min_age === null || job.min_age === undefined || job.min_age === '' ? NaN : Number(job.min_age);
  if (Number.isFinite(minAge) && minAge < 16) {
    flags.push(`Minimum age is ${minAge}: under 16 has stricter work-permit and hours rules, so it's worth a look`);
  }

  return flags;
}


// ---------- which fields changed since the last approval ----------

// The listing fields an admin's approval covers: the same list as jobs_count_employer_edits in
// backend/sql/employer-portal.sql (step 7), which raises a listing's version when any of them
// changes. (Not the deadline or the status: those change without a new review, decision D3)
export const REVIEWED_FIELDS = [
  'title', 'organization', 'type', 'level', 'location', 'setting', 'paid', 'pay_text', 'description',
  'requirements', 'apply_url', 'department', 'responsibilities', 'skills', 'employment_type', 'start_date', 'end_date',
  'pay_min', 'pay_max', 'pay_period', 'benefits', 'coop_term', 'duration_weeks', 'eligible_majors', 'eligible_years',
  'min_age', 'min_experience_years', 'schedule', 'apply_instructions', 'required_documents',
];
// the ones that are numbers (the database can send 15 for one and "15.00" for the other)
const NUMBER_FIELDS = new Set(['pay_min', 'pay_max', 'duration_weeks', 'min_age', 'min_experience_years']);

// do two values say the same thing? (empty = null; numbers compared as numbers; lists in order)
function sameValue(field: string, a: unknown, b: unknown): boolean {
  const x = a ?? null;
  const y = b ?? null;
  if (NUMBER_FIELDS.has(field) && x !== null && y !== null) return Number(x) === Number(y);
  return JSON.stringify(x) === JSON.stringify(y);
}

// The fields that changed since the last approval, in the order of REVIEWED_FIELDS:
//   job          the listing as it is now
//   approvedCopy the listing's approved_copy column: the fields as the admin approved them (saved
//                by review_job), or null/undefined when it was never approved, or the column
//                doesn't exist yet. Then the answer is [] (nothing to compare with)
// A field missing from the copy is skipped: we can't say it changed if we don't know what it was
export function changedFields(job: Listing, approvedCopy: unknown): string[] {
  if (!approvedCopy || typeof approvedCopy !== 'object' || Array.isArray(approvedCopy)) return [];
  const copy = approvedCopy as Listing;
  return REVIEWED_FIELDS.filter((field) => Object.hasOwn(copy, field) && !sameValue(field, job[field], copy[field]));
}

// Tests for listing-flags.ts (package P7, 2026-12-05): the flags the admin page shows on an employer
// listing, the website helpers, look-alike company names, and which fields changed since approval.
// Plain functions, so no server and no database: nothing here touches the internet.
// run them:   cd backend  &&  npx tsx --test src/listing-flags.test.ts     (or npm test for every test file)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { changedFields, hiddenName, listingFlags, sameNameKey, websiteDomain } from './listing-flags.js';

// A listing with nothing worrying in it: paid with an amount, the Apply link on the company's own
// site, an ordinary description that mentions "Node.js", "B.S.", "a.m.", "2026-2027", "$25/hr", a
// ZIP code, direct deposit, signal processing and Microsoft Outlook (none of which is a flag)
function cleanListing(fields: Record<string, unknown> = {}) {
  return {
    title: 'Bakery Assistant',
    organization: 'Acme Bakery',
    type: 'internship',
    level: 'high-school',
    location: 'Worcester, MA 01608',
    paid: true,
    pay_text: '$25/hr, paid every two weeks by direct deposit',
    description: 'Help our team from 8 a.m. to noon during the 2026-2027 school year. A B.S. in anything is not needed.\n'
      + 'Bonus: you have tried Node.js, Microsoft Outlook, or worked on signal processing in a class.',
    requirements: ['Be on time', 'Lift 20 pounds'],
    responsibilities: ['Pack orders'],
    skills: ['Teamwork'],
    benefits: ['Free bread'],
    apply_url: 'https://acmebakery.example/jobs/assistant',
    min_age: 16,
    ...fields,
  };
}
const company: Parameters<typeof listingFlags>[1] = { website: 'https://www.acmebakery.example/about', loginEmail: 'pat@acmebakery.example' };

// the flags of a listing with these changes, and a helper that checks one flag is there
const flagsOf = (fields: Record<string, unknown>, who = company) => listingFlags(cleanListing(fields), who);
function hasFlag(fields: Record<string, unknown>, pattern: RegExp, who = company) {
  const flags = flagsOf(fields, who);
  assert.ok(flags.some((flag) => pattern.test(flag)), `${pattern} in ${JSON.stringify(flags)}`);
  return flags;
}


test('a clean listing has no flags (ordinary words like direct deposit, Node.js and $25/hr never count)', () => {
  assert.deepEqual(listingFlags(cleanListing(), company), []);
  // a college listing can be unpaid or leave pay out without a flag (the pay flags are for minors)
  assert.deepEqual(flagsOf({ level: 'college', paid: false, pay_text: null }), []);
  assert.deepEqual(flagsOf({ level: 'college', paid: null, pay_text: null }), []);
  // a link on a subdomain of the website, and the website on a subdomain of the link, are the same site
  assert.deepEqual(flagsOf({ apply_url: 'https://jobs.acmebakery.example/1' }), []);
  assert.deepEqual(flagsOf({}, { website: 'https://shop.acmebakery.example/', loginEmail: null }), []);
  // no minimum age at all is fine
  assert.deepEqual(flagsOf({ min_age: null }), []);
});

test('scam phrases: fees and deposits, ways of sending money, personal details, private chats', () => {
  // fees and deposits (but not "direct deposit", see the clean listing)
  for (const words of ['A $50 registration fee is due on day one', 'Small deposit required', 'Buy a starter kit first', 'You pay for training']) {
    hasFlag({ description: words }, /^Mentions a fee or deposit .*in Description/);
  }
  // ways of sending money
  for (const words of ['Pay with gift cards', 'We wire transfer your first check', 'Send it by Zelle', 'Venmo works', 'Use Cash App',
    'Paid in crypto', 'Bitcoin only', 'Western Union', 'Send $JobsNow a tip']) {
    hasFlag({ description: words }, /^Names a way of sending money/);
  }
  // personal details
  for (const words of ['Send your SSN', 'your social security number', 'bank account for payroll', 'routing number',
    'a credit card to hold your spot', 'a copy of your passport', "your driver's license", 'a photo ID', 'ID number', 'date of birth']) {
    hasFlag({ requirements: [words] }, /^Asks about personal details .*in Requirements/);
  }
  // moving to a private chat, and @handles
  for (const words of ['Message us on WhatsApp', 'join our Telegram', 'add us on Snapchat', 'text me for details', 'DM me', 'we talk on Signal',
    'follow @hiring_now']) {
    hasFlag({ apply_instructions: words }, /^Points students to a private chat .*in How to apply/);
  }

  // the flag quotes what it found, and names the first box it's in (the title comes first)
  assert.deepEqual(flagsOf({ title: 'Assistant (Zelle pay)', description: 'Paid with Venmo' }),
    ['Names a way of sending money ("Zelle", in Title), which scams ask for']);
  // one flag per kind, however many words of that kind there are
  assert.equal(flagsOf({ description: 'Zelle, Venmo, Cash App, or crypto' }).length, 1);
  // tricks to hide a word: full-width letters, and an invisible character in the middle
  hasFlag({ description: 'Pay by Ｚｅｌｌｅ' }, /sending money \("Zelle"/);
  hasFlag({ description: 'Pay by Ve​nmo' }, /sending money \("Venmo"/);
});

test('disguised contact details, and plain ones the text rules should have stopped', () => {
  for (const words of ['pat at gmail dot com', 'pat (at) bakery', 'pat[dot]baker', 'my gmail is patbaker', 'acmebakery dot com',
    'call 6 1 7 5 5 5 0 1 3 4']) {
    hasFlag({ description: words }, /^Looks like contact details written to get past our checks/);
  }
  // a plain email, link or phone number (only in a listing saved before the text rules existed)
  hasFlag({ description: 'Write to pat@acmebakery.example' }, /^Has an email address in Description \("pat@acmebakery\.example"\)/);
  hasFlag({ schedule: 'See www.acmebakery.example' }, /^Has a web link in Schedule/);
  hasFlag({ benefits: ['Call (617) 555-0134'] }, /^Has a phone number in Benefits/);
  // a ZIP+4 or a year range is not a phone number
  assert.deepEqual(flagsOf({ location: 'Boston, MA 02115-1234', description: 'For 2026-2027 and 2027-2028' }), []);
});

test('pay on a listing high schoolers can apply to: unpaid, not saying, or no amount', () => {
  for (const level of ['high-school', 'both']) {
    hasFlag({ level, paid: false }, /^Unpaid, and open to high school students/);
    hasFlag({ level, paid: null }, /^Doesn't say whether it's paid/);
    hasFlag({ level, paid: undefined }, /^Doesn't say whether it's paid/);
    hasFlag({ level, paid: true, pay_text: null }, /^Says it's paid but not how much/);
  }
  // an amount in pay_min (with no pay line) counts as saying how much
  assert.deepEqual(flagsOf({ paid: true, pay_text: null, pay_min: 15, pay_max: 18, pay_period: 'hour' }), []);
});

test('the Apply link: a form site, off the company website, a hidden name, missing, or not https', () => {
  // form sites (one flag each, not also "off the website")
  for (const [link, name] of [
    ['https://docs.google.com/forms/d/e/abc/viewform', 'Google Forms'], ['https://forms.gle/abc123', 'Google Forms'],
    ['https://forms.office.com/r/abc', 'Microsoft Forms'], ['https://forms.microsoft.com/abc', 'Microsoft Forms'],
    ['https://acme.typeform.com/to/abc', 'Typeform'], ['https://form.jotform.com/123', 'Jotform'],
  ]) {
    const flags = flagsOf({ apply_url: link });
    assert.equal(flags.length, 1, link);
    assert.match(flags[0]!, new RegExp(`^The Apply link is a ${name} form`));
  }
  // a Google Doc that isn't a form is just another site
  hasFlag({ apply_url: 'https://docs.google.com/document/d/abc' }, /goes to docs\.google\.com, not the company website's domain/);

  // off the company website's domain
  assert.deepEqual(flagsOf({ apply_url: 'https://other.example/apply' }),
    ['The Apply link goes to other.example, not the company website\'s domain (acmebakery.example)']);
  // no website to compare with: no flag
  assert.deepEqual(flagsOf({ apply_url: 'https://other.example/apply' }, { website: null, loginEmail: 'pat@acmebakery.example' }), []);
  // a link at the CONFIRMED login email's work domain counts as theirs (website: a Google Maps page)
  const maps = { website: 'https://www.google.com/maps/place/Acme', loginEmail: 'pat@acmebakery.example' };
  assert.deepEqual(flagsOf({}, maps), []);
  // ...but a free email domain never does
  hasFlag({ apply_url: 'https://gmail.com/x' }, /goes to gmail\.com/, { website: 'https://acmebakery.example', loginEmail: 'pat@gmail.com' });

  // another name hidden inside the address (one flag, not also "off the website")
  assert.deepEqual(flagsOf({ apply_url: 'https://acmebakery.com.evil.io/apply' }),
    ['The Apply link\'s address (acmebakery.com.evil.io) has "acmebakery.com" inside it, but it really goes to evil.io: a trick to look like another site']);

  // missing, not a web address, or http
  hasFlag({ apply_url: null }, /^No Apply link/);
  hasFlag({ apply_url: '   ' }, /^No Apply link/);
  hasFlag({ apply_url: 'javascript:alert(1)' }, /isn't a web address we can read/);
  hasFlag({ apply_url: 'not a link' }, /isn't a web address we can read/);
  hasFlag({ apply_url: 'http://acmebakery.example/jobs' }, /starts with http:\/\/, not https:\/\//);
});

test('a minimum age under 16 is worth a look', () => {
  assert.deepEqual(flagsOf({ min_age: 14 }), ['Minimum age is 14: under 16 has stricter work-permit and hours rules, so it\'s worth a look']);
  hasFlag({ min_age: '15' }, /^Minimum age is 15/);
  assert.deepEqual(flagsOf({ min_age: 16 }), []);
  assert.deepEqual(flagsOf({ min_age: 18 }), []);
});

test('hiddenName: an address with another name inside it; country endings are normal', () => {
  assert.deepEqual(hiddenName('bakery.com.evil.io'), { looksLike: 'bakery.com', really: 'evil.io' });
  assert.deepEqual(hiddenName('www.bakery.org.jobs.example'), { looksLike: 'www.bakery.org', really: 'jobs.example' });
  assert.deepEqual(hiddenName('Bakery.COM.evil.io.'), { looksLike: 'bakery.com', really: 'evil.io' });
  for (const host of ['bakery.com', 'www.bakery.com', 'bakery.co.uk', 'bakery.com.au', 'school.edu.au', 'jobs.us.acme.com', 'com.example.org']) {
    assert.equal(hiddenName(host), null, host);
  }
  assert.equal(websiteDomain('https://WWW.Bakery.com/about'), 'bakery.com');
  assert.equal(websiteDomain('not a website'), '');
});

test('sameNameKey: names that look the same compare as the same', () => {
  const acme = sameNameKey('Acme Bakery');
  assert.equal(acme, 'acme bakery');
  // capitals, spaces, full-width letters, invisible characters
  for (const name of ['  ACME   bakery ', 'Ａｃｍｅ Bakery', 'Ac​me Bakery']) assert.equal(sameNameKey(name), acme, name);
  // all-Cyrillic and all-Greek look-alikes ("Асме Вакеrу": А, с, м, е, В, а, к, е, у are Cyrillic)
  assert.equal(sameNameKey('Асме Вакеrу'), acme);
  assert.equal(sameNameKey('Αcmε Bakery'), acme);
  // other names stay different, and no name is ''
  assert.notEqual(sameNameKey('Acme Bakeries'), acme);
  assert.equal(sameNameKey(null), '');
  assert.equal(sameNameKey(''), '');
});

test('changedFields: the fields that differ from the approved copy, never the deadline or status', () => {
  const approved = cleanListing({ pay_min: 15, start_date: '2027-06-01' });
  // nothing changed
  assert.deepEqual(changedFields(approved, approved), []);
  // a few fields changed (numbers compared as numbers: 15 and "15.00" are the same)
  const now = { ...approved, description: 'New words', apply_url: 'https://acmebakery.example/new', requirements: ['Be on time'],
    pay_min: '15.00', deadline: '2027-01-01', status: 'pending' };
  assert.deepEqual(changedFields(now, approved), ['description', 'requirements', 'apply_url']);
  // empty and missing are the same
  assert.deepEqual(changedFields({ ...approved, department: undefined }, { ...approved, department: null }), []);
  // a field the copy doesn't have is skipped (we can't say it changed)
  assert.deepEqual(changedFields({ title: 'New', schedule: 'Weekends' }, { title: 'Old' }), ['title']);
  // never approved, or no copy yet: nothing to compare with
  for (const copy of [null, undefined, 'text', [1, 2]]) assert.deepEqual(changedFields(now, copy), []);
});

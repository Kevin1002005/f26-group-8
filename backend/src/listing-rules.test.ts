// Tests for listing-rules.ts: the rules for what an employer may type into a listing or their
// company profile. Plain functions, so these call them directly (no server, no database).
// These cover draft validation and the separate checks before sending a listing for review.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contactDetailsProblem, findContactDetails, isRealDate, oneLine, readListingFields, listingReadyProblem, oneYearFromToday } from './listing-rules.js';

// a job the way the Post a job form would send it
const goodJob = {
  title: 'Software Engineering Intern', type: 'internship', level: 'college', location: 'Boston, MA',
  setting: 'hybrid', paid: true, pay_text: '$25/hr', deadline: oneYearFromToday(),
  description: 'First line.\nSecond line.', requirements: ['Python', '   ', 'Git'], apply_url: 'https://acme.example/jobs/1',
};

// readListingFields's answer when it should be fine: the fields (the test fails if it's a problem)
function fieldsOf(body: unknown, partial = false) {
  const read = readListingFields(body, partial ? goodJob : null);
  assert.ok('fields' in read, `expected fields, got: ${JSON.stringify(read)}`);
  return read.fields;
}
// true if readListingFields refuses the body (a problem, which the routes turn into a 400)
const refused = (body: unknown, partial = false) => 'problem' in readListingFields(body, partial ? goodJob : null);


// ---------- readListingFields (Anthony's JB5 tests) ----------

test('readListingFields: a whole job comes back cleaned up: blank requirements dropped, the description keeps its lines', () => {
  const fields = fieldsOf(goodJob);
  assert.deepEqual(fields.requirements, ['Python', 'Git']);
  assert.equal(fields.description, 'First line.\nSecond line.');
  assert.equal(fields.title, 'Software Engineering Intern');
  assert.equal(fields.apply_url, 'https://acme.example/jobs/1');
});

test('readListingFields: the server decides status, source, owner and company, never the body', () => {
  const fields = fieldsOf({
    ...goodJob, status: 'open', source: 'greenhouse', posted_by: crypto.randomUUID(), organization: 'Google',
    external_id: 'x', id: crypto.randomUUID(),
  });
  for (const key of ['status', 'source', 'posted_by', 'organization', 'external_id', 'id']) {
    assert.equal(key in fields, false, key);
  }
});

test('readListingFields: bad fields are refused with a clear message', () => {
  const bad = [
    { ...goodJob, title: '' },
    { ...goodJob, title: undefined },
    { ...goodJob, title: 'x'.repeat(151) },
    { ...goodJob, title: 'PhD Research Intern' },
    { ...goodJob, type: 'full-time' },
    { ...goodJob, level: 'unknown' },
    { ...goodJob, setting: 'moon' },
    { ...goodJob, paid: 'yes' },
    { ...goodJob, deadline: '2020-01-01' },
    { ...goodJob, deadline: '2099-02-30' },
    { ...goodJob, deadline: 'next week' },
    { ...goodJob, requirements: 'Python' },
    { ...goodJob, requirements: Array(21).fill('Python') },
    { ...goodJob, apply_url: 'javascript:alert(1)' },
    { ...goodJob, apply_url: 'http://acme.example/jobs' },
    { ...goodJob, description: 'x'.repeat(5001) },
    ['not', 'an', 'object'],
  ];
  for (const body of bad) {
    const read = readListingFields(body, null);
    assert.ok('problem' in read, JSON.stringify(body).slice(0, 80));
    assert.equal(typeof read.problem, 'string');
  }
});

test('readListingFields: a title alone saves a draft, and empty optional fields become null', () => {
  const fields = fieldsOf({ title: 'Research Assistant', location: '', apply_url: '' });
  assert.equal(fields.location, null);
  assert.equal(fields.apply_url, null);
  // (requirements wasn't sent, so it isn't in the fields: the database's default, [], fills it in)
  assert.equal('requirements' in fields, false);
});

test('readListingFields (changing a job): only returns fields the employer may change', () => {
  const fields = fieldsOf({ title: 'Hardware Intern', location: null, status: 'open', organization: 'Google' }, true);
  assert.deepEqual(fields, { title: 'Hardware Intern', location: null });
  assert.deepEqual(fieldsOf({}, true), {});
  assert.deepEqual(fieldsOf({ status: 'open' }, true), {});
  assert.ok(refused({ apply_url: 'javascript:alert(1)' }, true));
  assert.ok(refused({ title: 'MBA Intern' }, true));
});

test('readListingFields: apply_url at most 500 letters, no spaces or hidden characters, saved the standard way', () => {
  for (const apply_url of ['https://acme.example/' + 'a'.repeat(500), 'https://acme.example/apply now', 'https://acme.example/\u0000', 'https://acme.example/​x']) {
    assert.ok(refused({ ...goodJob, apply_url }), apply_url.slice(0, 40));
  }
  assert.equal(fieldsOf({ ...goodJob, apply_url: 'HTTPS://Acme.Example' }).apply_url, 'https://acme.example/');
  // 118 letters as typed, but each é becomes %C3%A9 in the standard form: over 500, so refused
  // (this checks the length is measured AFTER writing it the standard way)
  assert.ok(refused({ ...goodJob, apply_url: 'https://a.example/' + 'é'.repeat(100) }));
});

test('readListingFields: invisible characters can\'t sneak a grad-school title past the rule, but emoji stay whole', () => {
  // a combining grapheme joiner, a variation selector, a Hangul filler, a zero-width joiner, a zero-width space
  for (const title of ['P͏hD Intern', 'P️hD Intern', 'Grㅤad Intern', 'P‍hD Intern', 'P​hD Intern']) {
    assert.ok(refused({ ...goodJob, title }), JSON.stringify(title));
  }
  // a title of nothing but zero-width joiners looks empty, so it is
  assert.ok(refused({ ...goodJob, title: '‍‌ ‍' }));
  // 👩‍💻 is two emoji held together by a zero-width joiner: it stays one emoji
  assert.equal(fieldsOf({ ...goodJob, title: 'Coding Intern \u{1F469}‍\u{1F4BB}' }).title, 'Coding Intern \u{1F469}‍\u{1F4BB}');
});

test('readListingFields: a year-0000 deadline is refused, not left for the database to fail on', () => {
  assert.ok(refused({ deadline: '0000-01-01' }, true));
});

test('readListingFields: text the database can\'t store is refused, and invisible and control characters are removed', () => {
  // half an emoji, in a one-line field, the description, and a requirement
  for (const body of [{ ...goodJob, title: 'Intern \ud800' }, { ...goodJob, description: 'Hi \udc00' }, { ...goodJob, requirements: ['ok', '\ud83d'] }]) {
    assert.ok(refused(body));
  }
  // \u0000 and other control characters are dropped from the description, line breaks stay
  const fields = fieldsOf({ ...goodJob, title: 'Design​ Intern', description: 'Line one.\r\nLine\u0000 two.\tEnd' });
  assert.equal(fields.title, 'Design Intern');
  assert.equal(fields.description, 'Line one.\nLine two.\tEnd');
});

test('readListingFields (changing a job): empty choices clear setting and paid, and a passed deadline doesn\'t block the edit', () => {
  const result = readListingFields({ title: 'Same Intern', setting: '', paid: '', deadline: '2020-01-01' }, { ...goodJob, deadline: '2020-01-01' });
  assert.ok('fields' in result);
  const fields = result.fields;
  assert.equal(fields.setting, null);
  assert.equal(fields.paid, null);
  assert.equal(fields.deadline, '2020-01-01');
});

test('isRealDate and oneLine: the small helpers', () => {
  assert.ok(isRealDate('2027-03-01'));
  for (const date of ['2027-02-30', '0000-01-01', '2027-3-1', 'soon']) assert.equal(isRealDate(date), false, date);
  assert.equal(oneLine('  Acme\tRobotics \n Inc. '), 'Acme Robotics Inc.');
  assert.equal(oneLine('‍'), '');
});


// ---------- contact details in text students read (findContactDetails) ----------

test('findContactDetails: ordinary writing is never mistaken for contact details', () => {
  const fine = [
    'Experience with Node.js and React', 'Working toward a B.S. in Biology', 'Shifts from 9 a.m. to 5 p.m.',
    'For the 2026-2027 school year', 'Pay: $25/hr', 'Boston, MA 02115', 'ZIP 02115-1234', 'ASP.NET and C#',
    'e.g. U.S. citizens, Ph.D. mentors, Acme Inc.', 'Grades 9-12, ages 14-18', 'Founded 1998, 2000 employees',
    'From 2026-06-01 to 2026-08-15', 'Lunch 12:00-1:00', 'We are a family bakery. Come say hi!', 'Version 3.12 of Python',
  ];
  for (const text of fine) assert.equal(findContactDetails(text), null, text);
});

test('findContactDetails: email addresses, web links, and phone numbers are found', () => {
  const found: [string, 'email' | 'link' | 'phone', string][] = [
    ['Email jobs@bakery.com to apply', 'email', 'jobs@bakery.com'],
    ['See https://bakery.example/jobs', 'link', 'https://bakery.example/jobs'],
    ['Visit www.bakery.com', 'link', 'www.bakery.com'],
    ['Find us at bakery.com', 'link', 'bakery.com'],
    ['Apply: bit.ly/abc123', 'link', 'bit.ly/abc123'],
    ['Call (617) 555-0134', 'phone', '(617) 555-0134'],
    ['Text 617.555.0134', 'phone', '617.555.0134'],
    ['Call 1-800-555-0134', 'phone', '1-800-555-0134'],
    ['WhatsApp +44 20 7946 0958', 'phone', '+44 20 7946 0958'],
  ];
  for (const [text, kind, what] of found) assert.deepEqual(findContactDetails(text), { kind, found: what }, text);
});

test('findContactDetails: hidden characters and look-alike letters can\'t disguise one', () => {
  // a zero-width space inside the address, and "fullwidth" letters
  assert.equal(findContactDetails('bake​ry.com')?.kind, 'link');
  assert.equal(findContactDetails('ｂａｋｅｒｙ．ｃｏｍ')?.kind, 'link');
  assert.equal(findContactDetails('jobs​@bakery.com')?.kind, 'email');
});

test('contactDetailsProblem: a plain message that names what was found, or null', () => {
  assert.equal(contactDetailsProblem('A family bakery since 1998', 'About', 'the Website box'), null);
  assert.match(contactDetailsProblem('See bakery.com', 'About', 'the Website box')!, /^About can't include a web link \(bakery\.com\)\. Put it in the Website box/);
  assert.match(contactDetailsProblem('Email jobs@bakery.com', 'About', 'the Website box')!, /^About can't include an email address/);
  assert.match(contactDetailsProblem('Call 617-555-0134', 'Headquarters', 'the Website box')!, /^Headquarters can't include a phone number/);
});

test('a draft must supply the full listing before entering review', () => {
  assert.equal(listingReadyProblem({ title: 'Research Assistant' })?.field, 'type');
  assert.equal(listingReadyProblem({ ...goodJob, level: 'high-school' })?.field, 'min_age');
  assert.equal(listingReadyProblem({ ...goodJob, level: 'high-school', min_age: 16, employment_type: 'contract' })?.field, 'employment_type');
  assert.equal(listingReadyProblem(goodJob), null);
});

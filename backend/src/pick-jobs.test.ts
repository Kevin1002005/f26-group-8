// Tests for pickJobs in jobs.ts: the filters on Opportunities, "within 25 miles of Worcester",
// and the "Want more?" suggestions. Made-up jobs only: no database, no internet.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { placesIn, findPlace, statesIn } from './places.js';
import { studentFrom } from './fit.js';

// jobs.ts makes the Supabase client when it's loaded (db.ts), and that needs an address and a
// key. These fake ones are never used: pickJobs doesn't talk to the database
process.env.SUPABASE_URL ??= 'http://localhost:54321';
process.env.SUPABASE_SECRET_KEY ??= 'not-a-real-key';
const { pickJobs, indexJobs } = await import('./jobs.js');
type Picks = Parameters<typeof pickJobs>[2];
type Job = ReturnType<typeof job>;
// pickJobs takes the jobs with their word index (word-index.ts), the way the route has them
const pick = (list: Job[], student: Parameters<typeof pickJobs>[1], f: Picks, useIndex = true) => pickJobs(indexJobs(list), student, f, useIndex);

// A made-up open job. tags: the majors the AI gave it (it counts as AI-read either way)
let nextId = 0;
function job(title: string, location: string | null, tags: string[] = [], extra: Record<string, unknown> = {}) {
  nextId++;
  const row = {
    id: `job-${nextId}`, title, organization: `Company ${nextId}`, type: 'internship', level: 'college',
    setting: location === null ? 'remote' : 'on-site', paid: null, location, deadline: null, posted_at: null,
    description: '', requirements: [], ai_majors: tags, ai_skills: [], ai_tagged_at: '2026-11-17T00:00:00Z', ...extra,
  };
  return { job: row, text: `${title} ${row.organization}`.toLowerCase(), places: placesIn(location), states: statesIn(location) };
}

const jobs = [
  job('Finance Intern', 'Worcester, MA'),                                       // 0 miles
  job('Accounting Intern', 'Framingham, MA'),                                   // about 20 miles
  job('Audit Intern', 'Boston, MA'),                                            // about 39 miles
  job('Finance Intern', 'Worcester, England, GB'),                              // not in the US
  job('Tax Intern', null),                                                      // remote
  job('Software Engineer Intern', 'Worcester, MA', ['Computer Science']),      // not finance
  job('Economic Research Intern', 'Worcester, MA', ['Economics']),             // a related field
  job('Treasury Analyst Intern', 'Shrewsbury, MA', ['Finance or Accounting']), // only the AI says finance
];
const finance = studentFrom({ major: 'Finance or Accounting', city: 'Worcester, MA' }, null);
const titles = (picked: ReturnType<typeof pick>) => picked.jobs.map((j) => `${j.title} @ ${j.location}`);
const picks = (more: Partial<Picks>): Picks => ({
  q: '', location: '', near: null, within: 25, hide: [], include: [], exclude: [], ...more,
});

test('within 25 miles of Worcester, for a Finance major', () => {
  const picked = pick(jobs, finance, picks({ location: 'worcester', near: findPlace('worcester', ['MA']), major: 'only' }));
  assert.deepEqual(titles(picked), [
    'Finance Intern @ Worcester, MA', 'Accounting Intern @ Framingham, MA', 'Treasury Analyst Intern @ Shrewsbury, MA',
  ]);
  // only 3, so it offers more: Boston (within 50), the remote job, and the Economics one
  assert.deepEqual(picked.suggestions, [
    { kind: 'wider', within: 50, count: 1 },
    { kind: 'remote', count: 1 },
    { kind: 'related', majors: ['Economics', 'Business', 'Mathematics or Statistics'], count: 1 },
  ]);
});

test('each suggestion, once picked, shows exactly the jobs it counted', () => {
  const near = findPlace('worcester', ['MA']);
  const at25 = pick(jobs, finance, picks({ location: 'worcester', near, major: 'only' })).total;
  const at50 = pick(jobs, finance, picks({ location: 'worcester', near, within: 50, major: 'only' }));
  assert.equal(at50.total, at25 + 1);
  assert.ok(titles(at50).includes('Audit Intern @ Boston, MA'));
  const remote = pick(jobs, finance, picks({ setting: 'remote', major: 'only' }));
  assert.deepEqual(titles(remote), ['Tax Intern @ null']);
  const related = pick(jobs, finance, picks({ location: 'worcester', near, major: 'related' }));
  assert.equal(related.total, at25 + 1);
  assert.ok(titles(related).includes('Economic Research Intern @ Worcester, MA'));
});

test('a state keeps every job in it', () => {
  const picked = pick(jobs, finance, picks({ location: 'ma', near: findPlace('ma'), major: 'only' }));
  assert.equal(picked.total, 4);   // Worcester, Framingham, Boston, Shrewsbury
  assert.ok(picked.jobs.every((j) => (j.location ?? '').endsWith('MA')));
});

test("a place that isn't on the map matches the words in the location, the old way", () => {
  const picked = pick(jobs, finance, picks({ location: 'england', near: findPlace('england') }));
  assert.deepEqual(titles(picked), ['Finance Intern @ Worcester, England, GB']);
});

test('no suggestions once 10 or more jobs match', () => {
  const many = Array.from({ length: 10 }, () => job('Finance Intern', 'Worcester, MA'));
  const picked = pick([...many, ...jobs], finance, picks({ location: 'worcester', near: findPlace('worcester'), major: 'only' }));
  assert.ok(picked.total >= 10);
  assert.deepEqual(picked.suggestions, []);
});

test('without a location or a major, every job passes and nothing is suggested', () => {
  const picked = pick(jobs, finance, picks({}));
  assert.equal(picked.total, jobs.length);
  assert.deepEqual(picked.suggestions, []);
});

test('the word index gives exactly the same answers as reading every job', () => {
  const extra = [
    job('C++ Developer Intern', 'Boston, MA', [], { description: 'Node.js, machine learning, and C# too. Excel/SQL.' }),
    job('Data Intern', 'Boston, MA', [], { description: 'maintain the pipeline' }),
  ];
  // the text pickJobs matches against includes the description
  for (const e of extra) e.text = `${e.job.title} ${e.job.organization} ${e.job.description}`.toLowerCase();
  const student = studentFrom({ major: 'Finance or Accounting', city: 'Worcester, MA', skills: ['C++', 'Node.js', 'machine learning', 'AI', 'Excel', 'SQL', 'C#'] }, null);
  for (const f of [
    picks({}),
    picks({ include: ['c++'] }), picks({ include: ['node.js', 'excel'] }), picks({ include: ['ai'] }), picks({ exclude: ['machine learning'] }),
    picks({ location: 'ma', near: findPlace('ma'), major: 'related' }),
  ]) {
    const fast = pick([...jobs, ...extra], student, f, true);
    const slow = pick([...jobs, ...extra], student, f, false);
    assert.deepEqual(fast, slow);
  }
  // and the tricky words find what they should: "ai" isn't in "maintain"
  assert.deepEqual(titles(pick(extra, student, picks({ include: ['ai'] }))), []);
  assert.deepEqual(titles(pick(extra, student, picks({ include: ['c++'] }))), ['C++ Developer Intern @ Boston, MA']);
});

test('a state search keeps jobs that only name the state, and not look-alikes', () => {
  const list = [
    job('Finance Intern', 'MA'), job('Audit Intern', 'Remote - MA'), job('Tax Intern', 'Worcester County, MA'),
    job('Treasury Intern', 'Massachusetts, US'), job('Accounting Intern', 'Washington, DC'), job('Bank Intern', 'Morgantown, West Virginia'),
  ];
  const at = (typed: string) => titles(pick(list, finance, picks({ location: typed, near: findPlace(typed) })));
  assert.deepEqual(at('ma'), ['Finance Intern @ MA', 'Audit Intern @ Remote - MA', 'Tax Intern @ Worcester County, MA', 'Treasury Intern @ Massachusetts, US']);
  // "Washington, DC" isn't in Washington state, and West Virginia isn't Virginia
  assert.deepEqual(at('wa'), []);
  assert.deepEqual(at('va'), []);
  assert.deepEqual(at('dc'), ['Accounting Intern @ Washington, DC']);   // "DC" typed alone is the city
  assert.deepEqual(titles(pick(list, finance, picks({ location: 'wv', near: findPlace('wv') }))), ['Bank Intern @ Morgantown, West Virginia']);
});

test('a city search still finds jobs listed under just that city name', () => {
  const list = [job('Finance Intern', 'Worcester'), job('Audit Intern', 'Greater Boston Area'), job('Tax Intern', 'Worcester, England')];
  const near = (typed: string) => titles(pick(list, finance, picks({ location: typed, near: findPlace(typed, ['MA']) })));
  assert.deepEqual(near('worcester'), ['Finance Intern @ Worcester']);
  assert.deepEqual(near('boston'), ['Audit Intern @ Greater Boston Area']);
});

test('"constructor" and other built-in names never crash a search', () => {
  const list = [job('Finance Intern', 'Constructor'), job('Audit Intern', 'Remote - Constructor'), job('Tax Intern', 'Worcester, MA')];
  assert.deepEqual(placesIn('Constructor'), []);
  assert.equal(findPlace('constructor'), null);
  const odd = studentFrom({ major: 'constructor', city: 'constructor' }, null);
  for (const f of [picks({}), picks({ major: 'only' }), picks({ major: 'related' }), picks({ location: 'constructor', near: findPlace('constructor') })]) {
    assert.doesNotThrow(() => pick(list, odd, f));
  }
});

test('short forms like "CS" and "Econ" count as the major on the list', () => {
  assert.equal(studentFrom({ major: 'CS' }, null).major, 'Computer Science');
  assert.equal(studentFrom({ major: 'C.S.' }, null).major, 'Computer Science');
  assert.equal(studentFrom({ major: 'econ' }, null).major, 'Economics');
  // so "For your major" finds the CS jobs, and not the finance ones
  const cs = studentFrom({ major: 'CS' }, null);
  assert.deepEqual(titles(pick(jobs, cs, picks({ major: 'only' }))), ['Software Engineer Intern @ Worcester, MA']);
});

test('a typed-in major with no words to look for leaves the major filter nothing to match', () => {
  // two letters we don't know, or only common words: the route (jobs.ts) skips &major= for these
  // and sends major_ignored, instead of a 400 that left Opportunities empty
  for (const major of ['QX', 'General Studies', 'Other']) {
    assert.deepEqual(studentFrom({ major }, null).majorWords, [], major);
  }
});

test('high school or college: the choice on the profile wins over the guess from the school name', () => {
  // the guess: only a school name with "high school" in it counts as high school
  assert.equal(studentFrom({ school: 'Boston Latin School' }, null).level, 'college');
  assert.equal(studentFrom({ school: 'Revere High School' }, null).level, 'high-school');
  // once they pick, the pick is used
  assert.equal(studentFrom({ school: 'Boston Latin School', level: 'high-school' }, null).level, 'high-school');
  assert.equal(studentFrom({ school: 'Revere High School', level: 'college' }, null).level, 'college');
  // anything else is ignored, and the guess is used
  assert.equal(studentFrom({ school: 'Revere High School', level: 'grad-school' }, null).level, 'high-school');
});

test('addedSince (new since your last visit, #23): only jobs ScoutSearch saved after that time, with the other filters too', () => {
  const lastVisit = Date.parse('2026-11-22T12:00:00Z');
  const list = [
    job('Finance Intern', 'Worcester, MA', [], { created_at: '2026-11-21T09:00:00Z' }),   // before the visit
    job('Audit Intern', 'Worcester, MA', [], { created_at: '2026-11-23T09:00:00Z', posted_at: '2026-10-01T00:00:00Z' }), // new here, posted long ago
    job('Tax Intern', 'Worcester, MA', [], { created_at: '2026-11-22T12:00:01Z' }),       // a second after
    job('Software Engineer Intern', 'Worcester, MA', ['Computer Science'], { created_at: '2026-11-24T09:00:00Z' }), // new, not finance
    job('Accounting Intern', 'Worcester, MA', [], { created_at: null }),                  // no time: not counted as new
  ];
  const picked = pick(list, finance, picks({ addedSince: lastVisit, major: 'only' }));
  assert.deepEqual(picked.jobs.map((j) => j.title), ['Audit Intern', 'Tax Intern']);
  assert.equal(picked.total, 2);
  // without it, every job that fits shows
  assert.equal(pick(list, finance, picks({ major: 'only' })).total, 4);
  // the slow way (no word index) gives the same answer
  assert.deepEqual(pick(list, finance, picks({ addedSince: lastVisit, major: 'only' }), false).jobs.map((j) => j.title), ['Audit Intern', 'Tax Intern']);
});

test('&experience=hide leaves out jobs whose post asks for years of experience, and counts them', () => {
  const list = [
    job('Needs Two Years Intern', 'Worcester, MA', [], { ai_years: 2 }),
    job('No Experience Intern', 'Worcester, MA', [], { ai_years: 0 }),
    job('Doesn\'t Say Intern', 'Worcester, MA', [], { ai_years: null }),
  ];
  const student = studentFrom({ city: 'Worcester, MA' }, null);
  const all = pick(list, student, picks({}));
  assert.deepEqual([all.total, all.hiddenForExperience], [3, 0]);
  const hidden = pick(list, student, picks({ experience: 'hide' }));
  // only the one that asks for 1 or more years goes; "doesn't say" always stays
  assert.deepEqual(hidden.jobs.map((j) => j.title).sort(), ['Doesn\'t Say Intern', 'No Experience Intern']);
  assert.equal(hidden.hiddenForExperience, 1);
  // the same without the word index
  assert.deepEqual(pick(list, student, picks({ experience: 'hide' }), false), hidden);
});

test('high schoolers\' filters: free or paid only, near me or online, and my grade', () => {
  const list = [
    job('Free Program', 'Worcester, MA', [], { level: 'high-school', type: 'program', pay_text: 'Free · a stipend', description: 'For grades 9-12.' }),
    job('Costly Program', 'Worcester, MA', [], { level: 'high-school', type: 'program', pay_text: 'Costs $5,793', description: 'For grades 9-12.' }),
    job('Seniors Program', 'Worcester, MA', [], { level: 'high-school', type: 'program', description: 'Open to 12th graders.' }),
    job('Boston Internship', 'Boston, MA', [], { level: 'both' }),
    job('Online Research', null, [], { level: 'both', type: 'research' }),
  ];
  const teen = studentFrom({ level: 'high-school', classYear: '10th grade', city: 'Worcester, MA' }, null);
  const names = (f: Partial<Picks>) => pick(list, teen, picks({ level: 'high-school', ...f })).jobs.map((j) => j.title).sort();
  // free or paid only: the one that costs money goes (the ones that don't say stay)
  assert.ok(!names({ cost: 'free-or-paid' }).includes('Costly Program'));
  assert.equal(names({ cost: 'free-or-paid' }).length, 4);
  // near me or online: Boston (about 39 miles) goes, the remote one stays
  const home = findPlace('Worcester, MA');
  assert.deepEqual(names({ nearMe: { home: home?.kind === 'city' ? home.place : null, within: 25 } }),
    ['Costly Program', 'Free Program', 'Online Research', 'Seniors Program']);
  // ...and with no city on their profile, only remote ones
  assert.deepEqual(names({ nearMe: { home: null, within: 25 } }), ['Online Research']);
  // my grade (10th): the program for 12th graders goes; posts that don't say a grade stay
  assert.deepEqual(names({ grade: 10 }), ['Boston Internship', 'Costly Program', 'Free Program', 'Online Research']);
  assert.equal(teen.grade, 10);
});

// NEW 2026-12-06 (Anthony): "Verified employers only" on Opportunities (&source=employer)
test('verified employers only: keeps the jobs posted on ScoutSearch, and the suggestions count only those', () => {
  const list = [
    job('Posted Here Intern', 'Worcester, MA', [], { source: 'employer' }),
    job('Remote Posted Here Intern', null, [], { source: 'employer' }),
    job('Imported Intern', 'Worcester, MA', [], { source: 'greenhouse' }),
    job('Imported Remote Intern', null, [], { source: 'simplify' }),
  ];
  const student = studentFrom({}, null);
  const onlyEmployers = pick(list, student, picks({ source: 'employer' }));
  assert.deepEqual(onlyEmployers.jobs.map((j) => j.title).sort(), ['Posted Here Intern', 'Remote Posted Here Intern']);
  // without it, every job shows
  assert.equal(pick(list, student, picks({})).total, 4);
  // in Worcester, "See remote jobs instead" counts the employer's remote job, not the imported one
  const near = findPlace('worcester', ['MA']);
  const inWorcester = pick(list, student, picks({ source: 'employer', location: 'worcester', near }));
  assert.deepEqual(inWorcester.suggestions, [{ kind: 'remote', count: 1 }]);
  // the same without the word index
  assert.deepEqual(pick(list, student, picks({ source: 'employer' }), false), onlyEmployers);
});

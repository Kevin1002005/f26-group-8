// Tests for the account routes (auth.ts): GET /api/auth/me (plans.md S4), that the old
// password routes are gone (S5), and POST /api/auth/employer-request (JB4).
// And who can reach a job (jobs.ts and job-status.ts), and which jobs a student can save to their
// Application tracker (applications.ts). Anthony's tests for the employer job routes
// (JB5) were here too: those routes were removed on 2026-12-05 (employers post through
// /api/employer instead, tested in employer.test.ts), and his tests of the job fields moved to
// listing-rules.test.ts with readJobFields.
// They run the real routes against a FAKE Supabase (fake-supabase.ts), so nothing here
// touches the team's real database or the internet.
// run them:   cd backend  &&  npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { startFakeSupabase, resetFake, newUser, addProfile, addRow, tokenFor, tables, authUsers, brokenTables, missingColumns, profileRaces } from './fake-supabase.js';

// the fake has to be running BEFORE the routes are loaded: db.ts makes the Supabase client
// as soon as it's imported, using SUPABASE_URL
const fake = await startFakeSupabase();
process.env.SUPABASE_URL = fake.url;
process.env.SUPABASE_SECRET_KEY = 'not-a-real-key';
// don't keep a copy of the open jobs between requests (jobs.ts CACHE_MS)
process.env.JOBS_CACHE_SECONDS = '0';
const { default: authRouter } = await import('./auth.js');
const { default: jobsRouter } = await import('./jobs.js');
// the Application tracker's routes: saving a job copies its apply link onto the card, and which
// jobs may be saved follows the same rule as a job by link (job-status.ts)
const { default: applicationsRouter } = await import('./applications.js');

// a small app with the same mount paths as app.ts
const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/jobs', jobsRouter);
app.use('/api/applications', applicationsRouter);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// the routes print the real reason for a failure with console.error (on purpose). Keep the
// test output clean, but remember what was printed so a test can check it
let printed: unknown[][] = [];
const realConsoleError = console.error;
before(() => { console.error = (...args: unknown[]) => { printed.push(args); }; });
after(async () => {
  console.error = realConsoleError;
  server.close();
  await fake.stop();
});
beforeEach(() => {
  resetFake();
  printed = [];
});

// one request to our app. Gives back the status and the parsed answer
async function call(method: string, path: string, options: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* not JSON (Express's own 404 page): keep the text */ }
  return { status: res.status, body: body as any };
}


// ---------- GET /api/auth/me (S4) ----------

test('me: no token, a garbage token, or an unknown token all get 401', async () => {
  assert.equal((await call('GET', '/api/auth/me')).status, 401);
  assert.equal((await call('GET', '/api/auth/me', { token: 'garbage' })).status, 401);
  // shaped like a real token (not expired, role 'authenticated'), but Supabase has never heard of it
  // (a new id: a token for an id the fake already knows would come out exactly the same)
  const unknownToken = tokenFor(crypto.randomUUID(), 'stranger@example.com', { register: false });
  assert.equal((await call('GET', '/api/auth/me', { token: unknownToken })).status, 401);
  assert.equal(tables.profiles!.length, 0);
});

test('me: the first visit makes a student profile, and later visits get the same one', async () => {
  const user = newUser('new@example.com');

  const first = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(first.status, 200);
  assert.deepEqual(first.body, {
    id: user.id, email: 'new@example.com', username: null, display_name: null, avatar_url: null,
    role: 'student', company_name: null, employer_verified: false,
    // (the employer portal: only employers have a state, so these are empty for a student)
    employer_status: null, employer_note: null, employer_requested_at: null, verified_at: null,
  });

  const second = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(second.status, 200);
  assert.deepEqual(second.body, first.body);
  // still only one row for this person
  assert.equal(tables.profiles!.filter((p) => p.id === user.id).length, 1);
});

test('me: a login with no email (e.g. a private GitHub email) still works', async () => {
  const user = newUser(null);
  const answer = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.email, null);
});

test('me: an existing profile comes back as it is (role and company too)', async () => {
  const user = newUser('boss@example.com');
  addProfile(user.id, { email: 'boss@example.com', display_name: 'Pat', role: 'employer', company_name: 'Acme', employer_verified: true });

  const answer = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.role, 'employer');
  assert.equal(answer.body.company_name, 'Acme');
  assert.equal(answer.body.employer_verified, true);
  // employer_status follows employer_verified (the trigger in employer-portal.sql)
  assert.equal(answer.body.employer_status, 'verified');
  assert.equal(answer.body.display_name, 'Pat');
  assert.equal(tables.profiles!.length, 1);
});

test('me: two first visits at once (S4d) both get the profile, not an error', async () => {
  const user = newUser();
  // another tab adds the profile right after this request looked for it, so our insert
  // hits the unique id rule (23505) and has to look again
  profileRaces.add(user.id);

  const answer = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.id, user.id);
  assert.equal(tables.profiles!.length, 1);
});

test('me: an account deleted while its token still works gets 401, not 500', async () => {
  const user = newUser();
  // gone from auth.users, so the profile's foreign key refuses the insert (23503)
  authUsers.delete(user.id);

  const answer = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(answer.status, 401);
  assert.equal(tables.profiles!.length, 0);
});

test('me: when the database fails, the answer is a generic 500 and the real reason is printed', async () => {
  const user = newUser();
  brokenTables.add('profiles');

  const answer = await call('GET', '/api/auth/me', { token: user.token });
  assert.equal(answer.status, 500);
  assert.deepEqual(answer.body, { error: 'Database error' });
  assert.ok(printed.some((args) => String(args[0]).includes('profile lookup failed')));
});


// ---------- the old password routes are gone (S5) ----------

test('the old /signup and /login routes no longer exist', async () => {
  const user = newUser();
  for (const path of ['/api/auth/signup', '/api/auth/login']) {
    // logged out: the login check runs first for everything under /api/auth
    assert.equal((await call('POST', path, { body: { username: 'a', password: 'b' } })).status, 401);
    // logged in: there's no such route
    assert.equal((await call('POST', path, { token: user.token, body: { username: 'a', password: 'b' } })).status, 404);
  }
});


// ---------- POST /api/auth/employer-request (JB4) ----------
// (2026-12-05, the employer portal: the body is { company_name, agree: true } now. The new rules,
// like high school accounts and asking again, are tested in employer.test.ts)

test('employer request: needs a login', async () => {
  assert.equal((await call('POST', '/api/auth/employer-request', { body: { company_name: 'Acme', agree: true } })).status, 401);
});

test('employer request: a student becomes an employer waiting for review (even before /me made the profile)', async () => {
  const user = newUser('hiring@example.com');

  const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: '  Acme\tRobotics  ', agree: true } });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.profile.id, user.id);
  assert.equal(answer.body.profile.role, 'employer');
  // the tab and the extra spaces are tidied up
  assert.equal(answer.body.profile.company_name, 'Acme Robotics');
  assert.equal(answer.body.profile.employer_verified, false);
  assert.equal(answer.body.profile.employer_status, 'awaiting');
  assert.equal(answer.body.profile.verified_at, null);
  // when they asked, for the waiting banner's "since {date}"
  assert.equal(answer.body.profile.employer_requested_at, tables.profiles![0]!.employer_requested_at);
  assert.ok(answer.body.profile.employer_requested_at);
  assert.equal(tables.profiles!.length, 1);
});

test('employer request: a missing, blank, non-text, or too-long company name gets 400 and changes nothing', async () => {
  const user = newUser();
  addProfile(user.id);
  for (const body of [{}, { company_name: '   ' }, { company_name: 42 }, { company_name: ['Acme'] }, { company_name: 'x'.repeat(101) }]) {
    const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body: { ...body, agree: true } });
    assert.equal(answer.status, 400, JSON.stringify(body));
    // the answer says which box is wrong
    assert.equal(answer.body.field, 'company_name');
  }
  assert.equal(tables.profiles![0]!.role, 'student');
});

test('employer request: only students can ask, and nobody can make themselves an admin', async () => {
  // a verified employer asking again, and an admin, both get 409 and keep their role
  for (const role of ['employer', 'admin']) {
    const user = newUser();
    addProfile(user.id, { role, company_name: 'Old Co', employer_verified: true });
    const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'New Co', agree: true } });
    assert.equal(answer.status, 409);
    const row = tables.profiles!.find((p) => p.id === user.id)!;
    assert.equal(row.role, role);
    assert.equal(row.company_name, 'Old Co');
    assert.equal(row.employer_verified, role === 'employer');
  }

  // extra fields in the body (role, employer_verified, employer_status) are ignored
  const sneaky = newUser();
  const answer = await call('POST', '/api/auth/employer-request', {
    token: sneaky.token, body: { company_name: 'Acme', agree: true, role: 'admin', employer_verified: true, employer_status: 'verified' },
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.profile.role, 'employer');
  assert.equal(answer.body.profile.employer_verified, false);
  assert.equal(answer.body.profile.employer_status, 'awaiting');
});

// (these two were part of JB5's tests, which checked company names next to job titles)
test('employer request: a company name of nothing but zero-width joiners is empty, and invisible characters are removed', async () => {
  const blank = newUser();
  assert.equal((await call('POST', '/api/auth/employer-request', { token: blank.token, body: { company_name: '‍', agree: true } })).status, 400);
  // half an emoji can't be stored: 400, not a database error
  const user = newUser();
  assert.equal((await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'Acme \ud800', agree: true } })).status, 400);
  // the character that flips text right-to-left (U+202E) is taken out
  const named = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'Ac‮me', agree: true } });
  assert.equal(named.status, 200);
  assert.equal(named.body.profile.company_name, 'Acme');
});


// ---------- the old employer job routes are gone (JB5, removed 2026-12-05) ----------
// Employers will post through /api/employer (employer.ts) instead. "mine" isn't shaped like a job
// id, so GET /api/jobs/mine is a plain 404 now (not a 500 from the database)

test('the JB5 routes no longer exist, and /api/jobs/mine is a 404', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme' });
  for (const token of [undefined, boss.token, admin().token]) {
    assert.equal((await call('POST', '/api/jobs', { token, body: { title: 'Design Intern', type: 'internship', level: 'college' } })).status, 404);
    assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token, body: { title: 'Changed' } })).status, 404);
    assert.equal((await call('POST', `/api/jobs/${job.id}/close`, { token })).status, 404);
    assert.equal((await call('DELETE', `/api/jobs/${job.id}`, { token })).status, 404);
    const mine = await call('GET', '/api/jobs/mine', { token });
    assert.equal(mine.status, 404);
    assert.deepEqual(mine.body, { error: 'Job not found' });
  }
  // nothing changed
  assert.equal(tables.jobs!.length, 1);
  assert.equal(jobRow(job.id)!.title, 'Data Intern');
  assert.equal(jobRow(job.id)!.status, 'open');
});


// people with each kind of account (their profiles already made)
function student() {
  const user = newUser('student@example.com');
  addProfile(user.id, { email: user.email });
  return user;
}
function employer(verified: boolean, company: string | null = 'Acme') {
  const user = newUser('boss@example.com');
  addProfile(user.id, { email: user.email, role: 'employer', company_name: company, employer_verified: verified });
  return user;
}
function admin() {
  const user = newUser('admin@example.com');
  addProfile(user.id, { email: user.email, role: 'admin' });
  return user;
}

// puts a job straight into the fake table (an imported one, unless fields say otherwise)
function addJob(fields: Record<string, unknown> = {}) {
  const row = {
    id: crypto.randomUUID(), title: 'Data Intern', organization: 'Outside Co', type: 'internship', level: 'college',
    location: null, setting: null, paid: null, pay_text: null, deadline: null, description: null, requirements: [],
    apply_url: 'https://outside.example/1', posted_by: null, created_at: new Date().toISOString(),
    posted_at: new Date().toISOString(), source: 'greenhouse', external_id: crypto.randomUUID(), status: 'open', last_seen_at: null,
    ...fields,
  };
  tables.jobs!.push(row);
  return row;
}
const jobRow = (id: string) => tables.jobs!.find((j) => j.id === id);


// ---------- Who can reach a job (job-status.ts, 2026-12-05) ----------
// The employer portal adds statuses students must never reach (draft, rejected...). These pin
// down the rules that have to hold BEFORE any of those exist: a job by link and the lists only
// show what's allowed, and no public answer carries the employer's account id (posted_by).

test('a job by link: open has its apply link; closed is shown without it; pending is not found', async () => {
  const boss = employer(true);
  const open = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open' });
  const closed = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'closed' });
  const waiting = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'pending' });

  const shownOpen = await call('GET', `/api/jobs/${open.id}`);
  assert.equal(shownOpen.status, 200);
  assert.equal(shownOpen.body.job.apply_url, open.apply_url);
  // a closed job still answers (a saved link shouldn't turn into "not found"), but with no way to apply
  const shownClosed = await call('GET', `/api/jobs/${closed.id}`);
  assert.equal(shownClosed.status, 200);
  assert.equal(shownClosed.body.job.status, 'closed');
  assert.equal(shownClosed.body.job.apply_url, null);
  assert.equal((await call('GET', `/api/jobs/${waiting.id}`)).status, 404);
});

test('public answers never include posted_by (the employer\'s account id)', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme' });
  const byLink = await call('GET', `/api/jobs/${job.id}`);
  assert.equal(byLink.status, 200);
  assert.equal('posted_by' in byLink.body.job, false);
  const list = await call('GET', '/api/jobs');
  assert.equal(list.status, 200);
  const listed = list.body.jobs.find((row: { id: string }) => row.id === job.id);
  assert.ok(listed, 'the open employer job is listed');
  assert.equal('posted_by' in listed, false);
});

test('a job by link: draft, waiting, and taken-down jobs are not found; paused answers without its apply link', async () => {
  const boss = employer(true);
  // (straight into the fake's table: the routes can't make these statuses yet)
  for (const status of ['draft', 'pending', 'rejected']) {
    const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status });
    assert.equal((await call('GET', `/api/jobs/${job.id}`)).status, 404, status);
  }
  const paused = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'paused' });
  const shown = await call('GET', `/api/jobs/${paused.id}`);
  assert.equal(shown.status, 200);
  assert.equal(shown.body.job.status, 'paused');
  assert.equal(shown.body.job.apply_url, null);
  // none of them are listed: the lists only show open jobs
  const list = await call('GET', '/api/jobs');
  assert.equal(list.body.jobs.length, 0);
});

test('/for-me never includes posted_by either', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme' });
  const forMe = await call('GET', '/api/jobs/for-me', { token: student().token });
  assert.equal(forMe.status, 200);
  const listed = forMe.body.jobs.find((row: { id: string }) => row.id === job.id);
  assert.ok(listed, 'the open employer job is in /for-me');
  assert.equal('posted_by' in listed, false);
});

// NEW 2026-12-06 (Anthony): Opportunities' "Verified employers only" box (?source=employer)
test('?source=employer lists only jobs posted on ScoutSearch, for guests and students', async () => {
  const boss = employer(true);
  const posted = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme' });
  addJob({ organization: 'Outside Co' });   // an imported one (source 'greenhouse')
  const account = student();
  for (const path of ['/api/jobs', '/api/jobs/for-me']) {
    // without it, both show
    const all = await call('GET', path, { token: account.token });
    assert.equal(all.body.jobs.length, 2, path);
    const only = await call('GET', path + '?source=employer', { token: account.token });
    assert.equal(only.status, 200, path);
    assert.deepEqual(only.body.jobs.map((row: { id: string }) => row.id), [posted.id], path);
    // any other source is a 400, like the other filters
    assert.equal((await call('GET', path + '?source=greenhouse', { token: account.token })).status, 400, path);
  }
});

test('Discovery keeps public jobs readable before the employer migration', async () => {
  const job = addJob({ department: 'Production', eligible_years: ['grade-11'], min_age: 16 });
  const account = student();
  const byLink = '/api/jobs/' + job.id;
  const details = await call('GET', byLink);
  assert.equal(details.body.job.department, 'Production');
  assert.deepEqual(details.body.job.eligible_years, ['grade-11']);
  assert.equal(details.body.job.min_age, 16);

  missingColumns.add('jobs.department');
  for (const path of [byLink, '/api/jobs', '/api/jobs/for-me']) {
    const answer = await call('GET', path, { token: account.token });
    assert.equal(answer.status, 200, path);
    const shown = answer.body.job ?? answer.body.jobs[0];
    assert.equal(shown.id, job.id, path);
    assert.equal('posted_by' in shown, false, path);
    assert.equal('min_age' in shown, false, path);
  }
});

test('a new account gets student Discovery after /auth/me, and other roles use the public list', async () => {
  const firstVisit = newUser();
  assert.equal((await call('GET', '/api/auth/me', { token: firstVisit.token })).status, 200);
  for (const path of ['/api/jobs/for-me', '/api/jobs/picked']) {
    assert.equal((await call('GET', path, { token: firstVisit.token })).status, 200, path);
    for (const restricted of [employer(false), employer(true), admin()]) {
      assert.equal((await call('GET', path, { token: restricted.token })).status, 403, path);
      assert.equal((await call('GET', '/api/jobs', { token: restricted.token })).status, 200);
    }
  }
});

test('/picked (Picked for you) never includes posted_by either', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme', level: 'high-school', type: 'program' });
  // an imported one too, from another company (each set of 3 picks comes from different companies)
  addJob({ level: 'high-school', organization: 'Outside Co' });
  // Picked for you only picks for a student who has said high school or college (picks.ts:
  // otherwise it answers with no jobs and ignored: 'level', and the test would pass without
  // checking anything). A high schooler is the simplest: they get jobs of any kind for their
  // level, with no major, skills, or resume needed
  const kid = student();
  addRow('student_profiles', { student_id: kid.id, data: { level: 'high-school' } });

  const picked = await call('GET', '/api/jobs/picked', { token: kid.token });
  assert.equal(picked.status, 200);
  assert.equal(picked.body.ignored, null);
  assert.equal(picked.body.jobs.length, 2);
  assert.ok(picked.body.jobs.some((row: { id: string }) => row.id === job.id), 'the open employer job is picked');
  for (const row of picked.body.jobs) assert.equal('posted_by' in row, false, row.organization);
});


// ---------- Saving a job to the Application tracker (applications.ts, 2026-12-05) ----------
// "Save" copies the job's title, company, deadline, and apply link onto the student's card, from
// the jobs table. Which jobs may be saved is the same list as a job by link (open, paused, closed),
// and the card only keeps the apply link while the job can still be applied to

test('saving to the tracker: an open job keeps its apply link; paused and closed ones are saved without it', async () => {
  const boss = employer(true);
  const kid = student();
  const open = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open', organization: 'Acme', apply_url: 'https://acme.example/apply' });
  const paused = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'paused', organization: 'Acme', apply_url: 'https://acme.example/paused' });
  const closed = addJob({ status: 'closed', apply_url: 'https://outside.example/closed' });

  const savedOpen = await call('POST', '/api/applications', { token: kid.token, body: { job_id: open.id } });
  assert.equal(savedOpen.status, 201);
  assert.equal(savedOpen.body.application.link, 'https://acme.example/apply');

  for (const job of [paused, closed]) {
    const saved = await call('POST', '/api/applications', { token: kid.token, body: { job_id: job.id } });
    assert.equal(saved.status, 201, job.status);
    // still saved (a student who saved it before it was paused shouldn't lose it), with the job's
    // own title, but no way to apply: GET /api/jobs/:id leaves the link out for these too
    assert.equal(saved.body.application.title, job.title, job.status);
    assert.equal(saved.body.application.link, null, job.status);
  }

  // and that's what's in the table: one card each, only the open job's with a link
  assert.deepEqual(
    tables.applications!.map((row) => [row.job_id, row.link]),
    [[open.id, 'https://acme.example/apply'], [paused.id, null], [closed.id, null]],
  );
});

test('saving to the tracker: draft, waiting, and taken-down jobs are not found, and nothing is saved', async () => {
  const boss = employer(true);
  const kid = student();
  // (straight into the fake's table: the routes can't make these statuses yet)
  for (const status of ['draft', 'pending', 'rejected']) {
    const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status });
    const answer = await call('POST', '/api/applications', { token: kid.token, body: { job_id: job.id } });
    assert.equal(answer.status, 404, status);
    // the same answer as a job that doesn't exist, so it doesn't say the listing is there
    assert.deepEqual(answer.body, { error: 'Job not found' }, status);
  }
  // (?? []: the fake only makes the applications table the first time something uses it)
  assert.equal((tables.applications ?? []).length, 0);
});

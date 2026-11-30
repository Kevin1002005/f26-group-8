// Tests for the account routes (auth.ts): GET /api/auth/me (plans.md S4), that the old
// password routes are gone (S5), and POST /api/auth/employer-request (JB4).
// And the employer and admin job routes (jobs.ts, JB5).
// They run the real routes against a FAKE Supabase (fake-supabase.ts), so nothing here
// touches the team's real database or the internet.
// run them:   cd backend  &&  npm test
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { startFakeSupabase, resetFake, newUser, addProfile, tokenFor, tables, authUsers, brokenTables, profileRaces, afterNextWrite } from './fake-supabase.js';

// the fake has to be running BEFORE the routes are loaded: db.ts makes the Supabase client
// as soon as it's imported, using SUPABASE_URL
const fake = await startFakeSupabase();
process.env.SUPABASE_URL = fake.url;
process.env.SUPABASE_SECRET_KEY = 'not-a-real-key';
// don't keep a copy of the open jobs between requests (jobs.ts CACHE_MS)
process.env.JOBS_CACHE_SECONDS = '0';
const { default: authRouter } = await import('./auth.js');
const { default: jobsRouter } = await import('./jobs.js');

// a small app with the same mount paths as app.ts
const app = express();
app.use(express.json());
app.use('/api/auth', authRouter);
app.use('/api/jobs', jobsRouter);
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

test('employer request: needs a login', async () => {
  assert.equal((await call('POST', '/api/auth/employer-request', { body: { company_name: 'Acme' } })).status, 401);
});

test('employer request: a student becomes an unverified employer (even before /me made the profile)', async () => {
  const user = newUser('hiring@example.com');

  const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: '  Acme\tRobotics  ' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.profile.id, user.id);
  assert.equal(answer.body.profile.role, 'employer');
  // the tab and the extra spaces are tidied up
  assert.equal(answer.body.profile.company_name, 'Acme Robotics');
  assert.equal(answer.body.profile.employer_verified, false);
  assert.equal(tables.profiles!.length, 1);
});

test('employer request: a missing, blank, non-text, or too-long company name gets 400 and changes nothing', async () => {
  const user = newUser();
  addProfile(user.id);
  for (const body of [{}, { company_name: '   ' }, { company_name: 42 }, { company_name: ['Acme'] }, { company_name: 'x'.repeat(101) }]) {
    const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body });
    assert.equal(answer.status, 400, JSON.stringify(body));
  }
  assert.equal(tables.profiles![0]!.role, 'student');
});

test('employer request: only students can ask, and nobody can make themselves an admin', async () => {
  // an employer asking again, and an admin, both get 409 and keep their role
  for (const role of ['employer', 'admin']) {
    const user = newUser();
    addProfile(user.id, { role, company_name: 'Old Co', employer_verified: true });
    const answer = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'New Co' } });
    assert.equal(answer.status, 409);
    const row = tables.profiles!.find((p) => p.id === user.id)!;
    assert.equal(row.role, role);
    assert.equal(row.company_name, 'Old Co');
    assert.equal(row.employer_verified, true);
  }

  // extra fields in the body (role, employer_verified) are ignored
  const sneaky = newUser();
  const answer = await call('POST', '/api/auth/employer-request', {
    token: sneaky.token, body: { company_name: 'Acme', role: 'admin', employer_verified: true },
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.profile.role, 'employer');
  assert.equal(answer.body.profile.employer_verified, false);
});


// ---------- employer and admin job routes (JB5) ----------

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

// a job the way the Post a job form would send it
const goodJob = {
  title: 'Software Engineering Intern', type: 'internship', level: 'college', location: 'Boston, MA',
  setting: 'hybrid', paid: true, pay_text: '$25/hr', deadline: '2099-01-01',
  description: 'First line.\nSecond line.', requirements: ['Python', '   ', 'Git'], apply_url: 'https://acme.example/jobs/1',
};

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

test('post a job: needs a login and an employer account', async () => {
  assert.equal((await call('POST', '/api/jobs', { body: goodJob })).status, 401);
  assert.equal((await call('POST', '/api/jobs', { token: student().token, body: goodJob })).status, 403);
  assert.equal((await call('POST', '/api/jobs', { token: admin().token, body: goodJob })).status, 403);
  assert.equal(tables.jobs!.length, 0);
});

test('post a job: an unverified employer gets a pending job, a verified one an open job', async () => {
  const waiting = employer(false);
  const first = await call('POST', '/api/jobs', { token: waiting.token, body: goodJob });
  assert.equal(first.status, 201);
  assert.equal(first.body.job.status, 'pending');
  assert.equal(first.body.job.organization, 'Acme');
  assert.equal(first.body.job.source, 'employer');
  assert.equal(first.body.job.posted_by, waiting.id);
  assert.deepEqual(first.body.job.requirements, ['Python', 'Git']);
  // the description keeps its lines
  assert.equal(first.body.job.description, 'First line.\nSecond line.');

  const verified = employer(true);
  const second = await call('POST', '/api/jobs', { token: verified.token, body: goodJob });
  assert.equal(second.status, 201);
  assert.equal(second.body.job.status, 'open');
});

test('post a job: the server decides status, source, owner and company, never the body', async () => {
  const boss = employer(false);
  const someoneElse = employer(true);
  const answer = await call('POST', '/api/jobs', {
    token: boss.token,
    body: { ...goodJob, status: 'open', source: 'greenhouse', posted_by: someoneElse.id, organization: 'Google', external_id: 'x', id: crypto.randomUUID() },
  });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.job.status, 'pending');
  assert.equal(answer.body.job.source, 'employer');
  assert.equal(answer.body.job.posted_by, boss.id);
  assert.equal(answer.body.job.organization, 'Acme');
  assert.equal(jobRow(answer.body.job.id)!.external_id, null);
});

test('post a job: bad fields get a 400 with a clear message, and nothing is saved', async () => {
  const boss = employer(true);
  const bad = [
    { ...goodJob, title: '' },
    { ...goodJob, title: undefined },
    { ...goodJob, title: 'x'.repeat(151) },
    { ...goodJob, title: 'PhD Research Intern' },
    { ...goodJob, type: 'full-time' },
    { ...goodJob, level: undefined },
    { ...goodJob, setting: 'moon' },
    { ...goodJob, paid: 'yes' },
    { ...goodJob, deadline: '2020-01-01' },
    { ...goodJob, deadline: '2099-02-30' },
    { ...goodJob, deadline: 'next week' },
    { ...goodJob, requirements: 'Python' },
    { ...goodJob, requirements: Array(21).fill('Python') },
    { ...goodJob, apply_url: 'javascript:alert(1)' },
    { ...goodJob, apply_url: 'acme.example/jobs' },
    { ...goodJob, description: 'x'.repeat(5001) },
    ['not', 'an', 'object'],
  ];
  for (const body of bad) {
    const answer = await call('POST', '/api/jobs', { token: boss.token, body });
    assert.equal(answer.status, 400, JSON.stringify(body).slice(0, 80));
    assert.equal(typeof answer.body.error, 'string');
  }
  assert.equal(tables.jobs!.length, 0);
});

test('post a job: the required fields alone are enough, and empty optional ones become null', async () => {
  const boss = employer(true);
  const answer = await call('POST', '/api/jobs', {
    token: boss.token, body: { title: 'Research Assistant', type: 'research', level: 'high-school', location: '', apply_url: '' },
  });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.job.location, null);
  assert.equal(answer.body.job.apply_url, null);
  assert.deepEqual(answer.body.job.requirements, []);
});

test('post a job: an employer with no company name, or with 100 jobs already, gets 409', async () => {
  const nameless = employer(true, null);
  assert.equal((await call('POST', '/api/jobs', { token: nameless.token, body: goodJob })).status, 409);

  const busy = employer(true);
  for (let i = 0; i < 100; i++) addJob({ source: 'employer', posted_by: busy.id, external_id: null, organization: 'Acme' });
  const answer = await call('POST', '/api/jobs', { token: busy.token, body: goodJob });
  assert.equal(answer.status, 409);
  assert.equal(tables.jobs!.length, 100);
});

test('post a job: when the database fails, the answer is a generic 500', async () => {
  const boss = employer(true);
  brokenTables.add('jobs');
  const answer = await call('POST', '/api/jobs', { token: boss.token, body: goodJob });
  assert.equal(answer.status, 500);
  assert.deepEqual(answer.body, { error: 'Database error' });
});

test('my jobs: an employer sees only their own, in every status', async () => {
  const boss = employer(false);
  const other = employer(true);
  const mine = [
    addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'pending' }),
    addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open' }),
    addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'closed' }),
  ];
  addJob({ source: 'employer', posted_by: other.id, external_id: null });
  addJob();

  const answer = await call('GET', '/api/jobs/mine', { token: boss.token });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.jobs.map((j: { id: string }) => j.id).sort(), mine.map((j) => j.id).sort());

  // "mine" isn't treated as a job id, and other accounts can't use it
  assert.equal((await call('GET', '/api/jobs/mine')).status, 401);
  assert.equal((await call('GET', '/api/jobs/mine', { token: student().token })).status, 403);
});

test('a pending job stays hidden from students until it opens', async () => {
  const boss = employer(false);
  const posted = await call('POST', '/api/jobs', { token: boss.token, body: goodJob });
  const id = posted.body.job.id;
  assert.equal((await call('GET', `/api/jobs/${id}`)).status, 404);

  // what verify_employer in roles.sql does
  jobRow(id)!.status = 'open';
  const shown = await call('GET', `/api/jobs/${id}`);
  assert.equal(shown.status, 200);
  assert.equal(shown.body.job.title, goodJob.title);
});

test('change a job: the owner can, other employers and students cannot', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, organization: 'Acme', location: 'Boston, MA' });

  const changed = await call('PATCH', `/api/jobs/${job.id}`, {
    token: boss.token, body: { title: 'Hardware Intern', location: null, status: 'open', organization: 'Google', posted_by: crypto.randomUUID() },
  });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.job.title, 'Hardware Intern');
  assert.equal(changed.body.job.location, null);
  // fields the server decides didn't change
  assert.equal(changed.body.job.organization, 'Acme');
  assert.equal(changed.body.job.posted_by, boss.id);
  // fields that weren't sent stay the same
  assert.equal(changed.body.job.type, 'internship');

  // someone else's job looks the same as a job that doesn't exist
  const other = employer(true);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: other.token, body: { title: 'Mine now' } })).status, 404);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: student().token, body: { title: 'Mine now' } })).status, 403);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { body: { title: 'Mine now' } })).status, 401);
  assert.equal(jobRow(job.id)!.title, 'Hardware Intern');
});

test('change a job: an admin can change any employer job, but not an imported one', async () => {
  const boss = employer(false);
  const posted = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'pending' });
  const imported = addJob();
  const staff = admin();

  const answer = await call('PATCH', `/api/jobs/${posted.id}`, { token: staff.token, body: { pay_text: '$30/hr' } });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.job.pay_text, '$30/hr');
  // the admin's edit doesn't open it: that's verify_employer's job
  assert.equal(answer.body.job.status, 'pending');

  assert.equal((await call('PATCH', `/api/jobs/${imported.id}`, { token: staff.token, body: { title: 'Changed' } })).status, 404);
  assert.equal(jobRow(imported.id)!.title, 'Data Intern');
});

test('change a job: a bad id is a 404, and an empty or bad change is a 400', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null });
  assert.equal((await call('PATCH', '/api/jobs/not-a-uuid', { token: boss.token, body: { title: 'X' } })).status, 404);
  assert.equal((await call('PATCH', `/api/jobs/${crypto.randomUUID()}`, { token: boss.token, body: { title: 'X' } })).status, 404);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: boss.token, body: {} })).status, 400);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: boss.token, body: { status: 'open' } })).status, 400);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: boss.token, body: { apply_url: 'javascript:alert(1)' } })).status, 400);
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: boss.token, body: { title: 'MBA Intern' } })).status, 400);
});

test('close a job: the owner or an admin can, and its link still works afterwards', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open' });

  const other = employer(true);
  assert.equal((await call('POST', `/api/jobs/${job.id}/close`, { token: other.token })).status, 404);
  assert.equal(jobRow(job.id)!.status, 'open');

  const closed = await call('POST', `/api/jobs/${job.id}/close`, { token: boss.token });
  assert.equal(closed.status, 200);
  assert.equal(closed.body.job.status, 'closed');
  // closing again is fine
  assert.equal((await call('POST', `/api/jobs/${job.id}/close`, { token: boss.token })).status, 200);
  // a student's saved link says it's closed instead of "not found"
  assert.equal((await call('GET', `/api/jobs/${job.id}`)).body.job.status, 'closed');

  const another = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open' });
  assert.equal((await call('POST', `/api/jobs/${another.id}/close`, { token: admin().token })).status, 200);
  assert.equal(jobRow(another.id)!.status, 'closed');
});

test('delete a job: an admin can delete any job', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null });
  const imported = addJob();
  const staff = admin();

  assert.equal((await call('DELETE', `/api/jobs/${job.id}`, { token: student().token })).status, 403);
  assert.equal((await call('DELETE', `/api/jobs/${job.id}`)).status, 401);
  assert.ok(jobRow(job.id));

  assert.equal((await call('DELETE', `/api/jobs/${job.id}`, { token: staff.token })).status, 204);
  assert.equal(jobRow(job.id), undefined);
  assert.equal((await call('DELETE', `/api/jobs/${imported.id}`, { token: staff.token })).status, 204);
  // already gone, or never there
  assert.equal((await call('DELETE', `/api/jobs/${job.id}`, { token: staff.token })).status, 404);
  assert.equal((await call('DELETE', '/api/jobs/not-a-uuid', { token: staff.token })).status, 404);
});

test('delete a job: an employer can take back their own pending job, but not one students may have seen', async () => {
  const boss = employer(false);
  const waiting = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'pending' });
  const shown = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'open' });
  const other = employer(false);
  const theirs = addJob({ source: 'employer', posted_by: other.id, external_id: null, status: 'pending' });

  assert.equal((await call('DELETE', `/api/jobs/${shown.id}`, { token: boss.token })).status, 409);
  assert.ok(jobRow(shown.id));
  assert.equal((await call('DELETE', `/api/jobs/${theirs.id}`, { token: boss.token })).status, 404);
  assert.ok(jobRow(theirs.id));
  assert.equal((await call('DELETE', `/api/jobs/${waiting.id}`, { token: boss.token })).status, 204);
  assert.equal(jobRow(waiting.id), undefined);
});


// ---------- fixes from the code review of JB4 / JB5 ----------

test('a pending job can\'t be closed (closing would publish it without a review)', async () => {
  const boss = employer(false);
  const posted = await call('POST', '/api/jobs', { token: boss.token, body: goodJob });
  const id = posted.body.job.id;

  for (const token of [boss.token, admin().token]) {
    const answer = await call('POST', `/api/jobs/${id}/close`, { token });
    assert.equal(answer.status, 409);
  }
  assert.equal(jobRow(id)!.status, 'pending');
  // still hidden: from its link, and from the tracker's lookup (GET /:id is what students use)
  assert.equal((await call('GET', `/api/jobs/${id}`)).status, 404);
  // someone else's pending job: the same 404 as a job that doesn't exist
  assert.equal((await call('POST', `/api/jobs/${id}/close`, { token: employer(false).token })).status, 404);
});

test('closing a pending job that an admin opens at that same moment says "try again" (and stays open)', async () => {
  const boss = employer(false);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'pending' });
  // the close only changes open jobs, so it changes nothing here. Right after that, before the
  // route looks the job up to explain why, an admin runs verify_employer and the job opens
  afterNextWrite.jobs = () => { jobRow(job.id)!.status = 'open'; };

  const answer = await call('POST', `/api/jobs/${job.id}/close`, { token: boss.token });
  assert.equal(answer.status, 409);
  // (the "still pending" answer is a 409 too: this checks it's the "try again" one)
  assert.match(answer.body.error, /try closing it again/i);
  assert.equal(jobRow(job.id)!.status, 'open');
  // pressing Close again works
  assert.equal((await call('POST', `/api/jobs/${job.id}/close`, { token: boss.token })).body.job.status, 'closed');
});

test('an unverified employer can\'t open their own pending job by changing it', async () => {
  const boss = employer(false);
  const posted = await call('POST', '/api/jobs', { token: boss.token, body: goodJob });
  const changed = await call('PATCH', `/api/jobs/${posted.body.job.id}`, { token: boss.token, body: { title: 'New title', status: 'open' } });
  assert.equal(changed.status, 200);
  assert.equal(changed.body.job.title, 'New title');
  assert.equal(changed.body.job.status, 'pending');
});

test('posting ignores an id in the body', async () => {
  const boss = employer(true);
  const chosen = crypto.randomUUID();
  const answer = await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, id: chosen } });
  assert.equal(answer.status, 201);
  assert.notEqual(answer.body.job.id, chosen);
});

test('pending jobs never show in the public job list or on Opportunities', async () => {
  const waiting = employer(false);
  const verified = employer(true);
  const hidden = await call('POST', '/api/jobs', { token: waiting.token, body: { ...goodJob, title: 'Hidden Intern' } });
  const shown = await call('POST', '/api/jobs', { token: verified.token, body: { ...goodJob, title: 'Shown Intern' } });

  const list = await call('GET', '/api/jobs');
  assert.equal(list.status, 200);
  const listed = list.body.jobs.map((j: { id: string }) => j.id);
  assert.ok(listed.includes(shown.body.job.id));
  assert.ok(!listed.includes(hidden.body.job.id));

  const forMe = await call('GET', '/api/jobs/for-me', { token: student().token });
  assert.equal(forMe.status, 200);
  const picked = forMe.body.jobs.map((j: { id: string }) => j.id);
  assert.ok(picked.includes(shown.body.job.id));
  assert.ok(!picked.includes(hidden.body.job.id));
});

// (that a changed job shows on Opportunities right away is tested in job-cache.test.ts, with
// the 5-minute copy turned on: here it's off, so every list is read fresh anyway)

test('the job caps: 100 open or waiting (closed ones free a place), 500 in total', async () => {
  const boss = employer(true);
  for (let i = 0; i < 100; i++) addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'closed' });
  // 100 closed ones don't stop a new post
  assert.equal((await call('POST', '/api/jobs', { token: boss.token, body: goodJob })).status, 201);

  const busy = employer(true);
  for (let i = 0; i < 100; i++) addJob({ source: 'employer', posted_by: busy.id, external_id: null, status: i % 2 ? 'open' : 'pending' });
  assert.equal((await call('POST', '/api/jobs', { token: busy.token, body: goodJob })).status, 409);

  const veteran = employer(true);
  for (let i = 0; i < 500; i++) addJob({ source: 'employer', posted_by: veteran.id, external_id: null, status: 'closed' });
  assert.equal((await call('POST', '/api/jobs', { token: veteran.token, body: goodJob })).status, 409);
});

test('apply_url: at most 500 letters, no spaces or hidden characters, saved the standard way', async () => {
  const boss = employer(true);
  for (const apply_url of ['https://acme.example/' + 'a'.repeat(500), 'https://acme.example/apply now', 'https://acme.example/\u0000', 'https://acme.example/​x']) {
    const answer = await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, apply_url } });
    assert.equal(answer.status, 400, apply_url.slice(0, 40));
  }
  const answer = await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, apply_url: 'HTTPS://Acme.Example' } });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.job.apply_url, 'https://acme.example/');

  // 118 letters as typed, but each é becomes %C3%A9 in the standard form: over 500, so refused
  // (this checks the length is measured AFTER writing it the standard way)
  const accents = await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, apply_url: 'https://a.example/' + 'é'.repeat(100) } });
  assert.equal(accents.status, 400);
});

test('more invisible characters can\'t sneak a grad-school title past the rule, but emoji stay whole', async () => {
  const boss = employer(true);
  // a combining grapheme joiner, a variation selector, a Hangul filler, and a zero-width joiner
  for (const title of ['P͏hD Intern', 'P️hD Intern', 'Grㅤad Intern', 'P‍hD Intern']) {
    assert.equal((await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, title } })).status, 400, JSON.stringify(title));
  }
  // a title, or a company name, of nothing but zero-width joiners looks empty, so it is
  assert.equal((await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, title: '‍‌ ‍' } })).status, 400);
  const blank = newUser();
  assert.equal((await call('POST', '/api/auth/employer-request', { token: blank.token, body: { company_name: '‍' } })).status, 400);
  // 👩‍💻 is two emoji held together by a zero-width joiner: it stays one emoji
  const answer = await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, title: 'Coding Intern 👩‍💻' } });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.job.title, 'Coding Intern 👩‍💻');
});

test('a year-0000 deadline is a 400, not a database error', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null });
  assert.equal((await call('PATCH', `/api/jobs/${job.id}`, { token: boss.token, body: { deadline: '0000-01-01' } })).status, 400);
});

test('my jobs: at most 500 come back, newest first', async () => {
  const boss = employer(true);
  for (let i = 0; i < 501; i++) {
    addJob({ source: 'employer', posted_by: boss.id, external_id: null, status: 'closed', created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString() });
  }
  const answer = await call('GET', '/api/jobs/mine', { token: boss.token });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.jobs.length, 500);
  // the oldest one (second 0) is the one left out
  assert.ok(answer.body.jobs[0].created_at > answer.body.jobs[499].created_at);
});

test('text the database can\'t store gets a 400 (not a 500), and invisible characters are removed', async () => {
  const boss = employer(true);
  // half an emoji, in a one-line field, the description, and a requirement
  for (const body of [{ ...goodJob, title: 'Intern \ud800' }, { ...goodJob, description: 'Hi \udc00' }, { ...goodJob, requirements: ['ok', '\ud83d'] }]) {
    assert.equal((await call('POST', '/api/jobs', { token: boss.token, body })).status, 400);
  }
  // a zero-width space can't sneak a grad-school title past the rule
  assert.equal((await call('POST', '/api/jobs', { token: boss.token, body: { ...goodJob, title: 'P​hD Intern' } })).status, 400);
  // \u0000 and other control characters are dropped from the description, line breaks stay
  const answer = await call('POST', '/api/jobs', {
    token: boss.token, body: { ...goodJob, title: 'Design​ Intern', description: 'Line one.\r\nLine\u0000 two.\tEnd' },
  });
  assert.equal(answer.status, 201);
  assert.equal(answer.body.job.title, 'Design Intern');
  assert.equal(answer.body.job.description, 'Line one.\nLine two.\tEnd');
  assert.equal(tables.jobs!.length, 1);

  // the same for a company name
  const user = newUser();
  assert.equal((await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'Acme \ud800' } })).status, 400);
  const named = await call('POST', '/api/auth/employer-request', { token: user.token, body: { company_name: 'Ac‮me' } });
  assert.equal(named.status, 200);
  assert.equal(named.body.profile.company_name, 'Acme');
});

test('changing a job: empty choices clear setting and paid, and a passed deadline doesn\'t block the edit', async () => {
  const boss = employer(true);
  const job = addJob({ source: 'employer', posted_by: boss.id, external_id: null, setting: 'remote', paid: true, deadline: '2020-01-01' });
  const answer = await call('PATCH', `/api/jobs/${job.id}`, {
    token: boss.token, body: { title: 'Same Intern', setting: '', paid: '', deadline: '2020-01-01' },
  });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.job.setting, null);
  assert.equal(answer.body.job.paid, null);
  assert.equal(answer.body.job.deadline, '2020-01-01');
});

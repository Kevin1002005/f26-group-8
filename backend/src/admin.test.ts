// Tests for the admin page's routes (admin.ts):
// Companies (package P4, 2026-12-05)
//   - who can use /api/admin (admins only)
//   - GET /api/admin/employers: the list, its filter and order, and the flags
//   - POST /api/admin/employers/:id/status: verify, reject, suspend, and lifting a suspension
// Listings (package P7, 2026-12-05), from "Listings" further down
//   - GET /api/admin/jobs: the queue, the filters, each listing's shape and flags
//   - POST /api/admin/jobs/:id/approve and /reject, DELETE /api/admin/jobs/:id
// (the flags themselves are tested one by one in listing-flags.test.ts)
// They run the real routes against the FAKE Supabase (fake-supabase.ts), so nothing here touches
// the team's real database or the internet. The database functions set_employer_status and
// review_job are faked below (fakeSetEmployerStatus, fakeReviewJob) to do what the real ones in
// backend/sql/employer-portal.sql do; the QA harness checks the real ones.
// run them:   cd backend  &&  npx tsx --test src/admin.test.ts     (or npm test for every test file)
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import express from 'express';
import { pickListingFields } from './listing-rules.js';
import {
  startFakeSupabase, resetFake, newUser, addProfile, addRow, removeRows, tables, brokenTables, missingColumns, afterNextRead, registerRpc, rpcCalls, rpcError,
} from './fake-supabase.js';

// the fake has to be running BEFORE the routes are loaded: db.ts makes the Supabase client
// as soon as it's imported, using SUPABASE_URL.
// Opportunities' kept copy of the open jobs is ON here (5 minutes, like the real site), to check
// that every admin action forgets it (routes.test.ts and employer.test.ts turn it off)
const fake = await startFakeSupabase();
process.env.SUPABASE_URL = fake.url;
process.env.SUPABASE_SECRET_KEY = 'not-a-real-key';
process.env.JOBS_CACHE_SECONDS = '300';
const { default: adminRouter } = await import('./admin.js');
const { openJobs, forgetOpenJobs } = await import('./jobs.js');

// a small app with the same mount path as app.ts
const app = express();
app.use(express.json());
app.use('/api/admin', adminRouter);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// the routes print the real reason for a failure with console.error (on purpose): keep the output clean
const realConsoleError = console.error;
before(() => { console.error = () => {}; });
after(async () => {
  console.error = realConsoleError;
  server.close();
  await fake.stop();
});
beforeEach(() => {
  resetFake();
  // resetFake forgets every faked database function, so they're faked again here
  registerRpc('set_employer_status', fakeSetEmployerStatus);
  registerRpc('review_job', fakeReviewJob);
  registerRpc('delete_admin_job', fakeDeleteAdminJob);
  // and each test starts with nothing kept
  forgetOpenJobs();
});

// one request to our app. Gives back the status and the parsed answer
async function call(method: string, path: string, options: { token?: string; body?: unknown } = {}) {
  const headers: Record<string, string> = {};
  if (options.token) headers.Authorization = `Bearer ${options.token}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(base + path, { method, headers, body: options.body === undefined ? undefined : JSON.stringify(options.body) });
  const text = await res.text();
  let body: unknown = text;
  try { body = JSON.parse(text); } catch { /* not JSON: keep the text */ }
  return { status: res.status, body: body as any };
}

const HOUR = 60 * 60 * 1000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
type Row = Record<string, unknown>;


// ---------- the fake set_employer_status ----------
// Does what the real function (employer-portal.sql step 12) does:
//   - stops with an error for an unknown state, for an admin reviewing their own account, and for an
//     id that isn't an employer (the same messages, in the same order)
//   - verifying: stops with 40001 if seen_company_version isn't the company profile's version now
//     (no company profile counts as 0): the admin read an older version of it
//   - sets the account's state, note, and reviewed time
//   - for any state but verified, takes down the listings students can reach (open, paused, closed),
//     and, unless it's 'awaiting', the ones waiting for review too: they become 'rejected' with the
//     note. Their links come off students' trackers, matched by job id only
//   - writes an admin_actions row (with the employer's login email only when rejecting or
//     suspending, like the real one), and gives back how many listings it took down
function fakeSetEmployerStatus(args: Row): number {
  const target = args.target_id as string;
  const status = args.new_status as string;
  const note = (args.admin_note ?? null) as string | null;
  const acting = (args.acting_admin ?? null) as string | null;
  if (!['awaiting', 'verified', 'rejected', 'suspended'].includes(status)) throw rpcError('P0001', `Unknown employer status ${status}`);
  if (acting === target) throw rpcError('P0001', 'Nobody can review their own account');
  const profile = tables.profiles!.find((p) => p.id === target && p.role === 'employer');
  if (!profile) throw rpcError('P0001', `No employer profile with id ${target}`);
  if (status === 'verified') {
    const company = tables.employer_profiles!.find((c) => c.employer_id === target);
    const current = company ? Number(company.version) : 0;
    if (args.seen_company_version !== current) throw rpcError('40001', 'The company profile changed while you were reading it');
  }
  const now = new Date().toISOString();
  // (the real trigger keeps employer_verified in step with the state)
  Object.assign(profile, { employer_status: status, employer_verified: status === 'verified', employer_note: note, employer_reviewed_at: now });

  let hidden = 0;
  if (status !== 'verified') {
    const takenDown = tables.jobs!.filter((job) => job.posted_by === target && job.source === 'employer'
      && (['open', 'paused', 'closed'].includes(job.status as string) || (job.status === 'pending' && status !== 'awaiting')));
    for (const job of takenDown) {
      Object.assign(job, { status: 'rejected', reviewed_at: now, reviewed_by: acting, review_note: note ?? 'Hidden while ScoutSearch reviews this account' });
    }
    const ids = new Set(takenDown.map((job) => job.id));
    for (const card of tables.applications ?? []) {
      if (ids.has(card.job_id) && card.link !== null) card.link = null;
    }
    hidden = takenDown.length;
  }
  const employerEmail = status === 'rejected' || status === 'suspended' ? profile.email : null;
  addRow('admin_actions', { admin_id: acting, action: `employer-${status}`, employer_id: target, employer_email: employerEmail, label: profile.company_name, note });
  return hidden;
}


// Mirrors review_job's rules and the update triggers for an approval or takedown.
function fakeReviewJob(args: Row) {
  const job = tables.jobs!.find((row) => row.id === args.target_job && row.source === 'employer');
  const approve = args.decision === 'approve';
  if (!job || (approve ? job.status !== 'pending' || job.version !== args.seen_version
    : !['pending', 'open', 'paused', 'closed'].includes(String(job.status)))) return false;
  if (job.posted_by === args.acting_admin) throw rpcError('P0001', 'Nobody can review their own listing');
  const owner = tables.profiles!.find((row) => row.id === job.posted_by);
  if (approve && owner?.employer_status !== 'verified') {
    throw rpcError('23514', 'Only a verified employer’s listing can be open');
  }
  const now = new Date().toISOString();
  if (approve) {
    if (!job.approved_at) job.posted_at = now;
    Object.assign(job, {
      status: 'open', approved_at: now, approved_version: job.version,
      approved_copy: { ...pickListingFields(job), organization: job.organization }, review_note: null,
    });
  } else {
    Object.assign(job, { status: 'rejected', review_note: args.admin_note });
    for (const card of tables.applications!) {
      if (card.job_id === job.id) card.link = null;
    }
  }
  Object.assign(job, { reviewed_at: now, reviewed_by: args.acting_admin });
  for (const report of tables.job_reports!) {
    if (report.job_id === job.id && report.resolved_at == null) {
      Object.assign(report, {
        resolved_at: now, resolved_by: args.acting_admin, resolution: approve ? 'no-problem' : 'removed',
      });
    }
  }
  addRow('admin_actions', {
    admin_id: args.acting_admin, action: approve ? 'job-approved' : 'job-rejected',
    employer_id: job.posted_by, employer_email: owner?.email, job_id: job.id,
    job_version: job.version, label: job.title, note: args.admin_note,
  });
  return true;
}

function fakeDeleteAdminJob(args: Row) {
  const job = tables.jobs!.find((item) => item.id === args.target_job && item.source === 'employer');
  if (!job) return false;
  addRow('admin_actions', {
    admin_id: args.acting_admin, action: 'job-deleted', employer_id: job.posted_by, job_id: job.id,
    job_version: job.version, label: job.title,
  });
  removeRows('jobs', [job]);
  return true;
}

// ---------- people, companies, and listings ----------

function student() {
  const user = newUser('student@example.com');
  addProfile(user.id, { email: user.email });
  return user;
}
// an employer account. Their login email is at their own website's domain unless a test says otherwise
function employer(status: 'awaiting' | 'verified' | 'rejected' | 'suspended', fields: Row = {}, email: string | null = 'pat@acmebakery.example') {
  const user = newUser(email);
  addProfile(user.id, {
    email, role: 'employer', company_name: 'Acme Bakery', employer_status: status,
    employer_requested_at: ago(48 * HOUR), employer_reviewed_at: status === 'awaiting' ? null : ago(24 * HOUR), ...fields,
  });
  return user;
}
function admin() {
  const user = newUser('admin@example.com');
  addProfile(user.id, { email: user.email, role: 'admin' });
  return user;
}
// a company profile with the website and the ticked checkbox (what a finished one has)
function addCompany(id: string, fields: Row = {}) {
  return addRow('employer_profiles', { employer_id: id, version: 1, website: 'https://acmebakery.example/', attested_at: ago(48 * HOUR), ...fields });
}
// an employer listing put straight into the fake table
function addListing(owner: string, fields: Row = {}) {
  return addRow('jobs', {
    title: 'Bakery Assistant', organization: 'Acme Bakery', type: 'internship', level: 'high-school', source: 'employer',
    posted_by: owner, external_id: null, status: 'draft', apply_url: 'https://acmebakery.example/apply', ...fields,
  });
}
// an imported job (from a job board), open
function addImportedJob(fields: Row = {}) {
  return addRow('jobs', {
    title: 'Data Intern', organization: 'Outside Co', type: 'internship', level: 'college', source: 'greenhouse',
    posted_by: null, external_id: randomUUID(), status: 'open', apply_url: 'https://outside.example/1', ...fields,
  });
}
// a card on a student's Application tracker
function addTrackerCard(studentId: string, jobId: string, link: string) {
  return addRow('applications', { id: randomUUID(), student_id: studentId, job_id: jobId, title: 'Bakery Assistant', organization: 'Acme Bakery', link });
}

const profileOf = (id: string) => tables.profiles!.find((p) => p.id === id)!;
const jobOf = (id: unknown) => tables.jobs!.find((j) => j.id === id)!;
// the ids of the jobs Opportunities would show right now (its kept copy, if it has one)
async function onOpportunities(): Promise<string[]> {
  const open = await openJobs();
  assert.ok(open, 'the open jobs loaded');
  return open.jobs.map((j) => j.job.id);
}
const setStatus = (token: string, id: string, body: unknown) => call('POST', `/api/admin/employers/${id}/status`, { token, body });
const list = (token: string, query = '') => call('GET', `/api/admin/employers${query}`, { token });


// ---------- who can use /api/admin ----------

test('/api/admin: guests get 401; students and employers (every state) get 403; admins get 200', async () => {
  const target = employer('awaiting', { company_name: 'Target Co' });
  addCompany(target.id);
  const routes = [
    ['GET', '/api/admin/employers', undefined],
    ['GET', '/api/admin/employers?status=awaiting', undefined],
    ['POST', `/api/admin/employers/${target.id}/status`, { status: 'verified', company_version: 1 }],
  ] as const;
  const notAdmins = [student(), employer('awaiting'), employer('verified'), employer('rejected', { employer_note: 'Add a website' }), employer('suspended', { employer_note: 'Scam' })];

  for (const [method, path, body] of routes) {
    const guest = await call(method, path, { body });
    assert.equal(guest.status, 401, `${method} ${path} as a guest`);
    for (const user of notAdmins) {
      const answer = await call(method, path, { token: user.token, body });
      assert.equal(answer.status, 403, `${method} ${path} as ${profileOf(user.id).role}`);
      // nothing about any employer is in a refusal
      assert.deepEqual(answer.body, { error: 'Not allowed' });
    }
  }
  // an employer can't verify their own account either
  const waiting = notAdmins[1]!;
  assert.equal((await setStatus(waiting.token, waiting.id, { status: 'verified' })).status, 403);
  // none of that reached the database function or changed anything
  assert.equal(rpcCalls.length, 0);
  assert.equal(profileOf(target.id).employer_status, 'awaiting');
  assert.equal(profileOf(waiting.id).employer_status, 'awaiting');
  assert.equal(tables.admin_actions!.length, 0);

  // an admin gets every route
  const staff = admin();
  for (const [method, path, body] of routes) {
    assert.equal((await call(method, path, { token: staff.token, body })).status, 200, `${method} ${path} as an admin`);
  }
  assert.equal(profileOf(target.id).employer_status, 'verified');
});


// ---------- GET /api/admin/employers ----------

test('employers: each one has their login email, company profile, dates, listing counts, and flags', async () => {
  const requested = ago(72 * HOUR);
  const reviewed = ago(3 * HOUR);
  const attested = ago(70 * HOUR);
  const boss = employer('verified', { employer_requested_at: requested, employer_reviewed_at: reviewed });
  addCompany(boss.id, {
    website: 'https://acmebakery.example/about', industry: 'Food and drink', description: 'A family bakery.\nWe hire students every summer.',
    company_size: '1-10', headquarters: 'Worcester, MA', contact_name: 'Pat Baker', business_email: 'jobs@acmebakery.example',
    contact_phone: '(508) 555-0134', attested_at: attested,
  });
  // listings in every status: 2 drafts, 1 of each other status
  for (const status of ['draft', 'draft', 'pending', 'open', 'paused', 'closed', 'rejected']) addListing(boss.id, { status });
  // someone else's listing and an imported job aren't counted
  const other = employer('awaiting', { company_name: 'Other Co' }, 'lee@otherco.example');
  addListing(other.id, { status: 'pending' });
  addImportedJob();
  // students and admins are never listed
  student();
  const staff = admin();

  const answer = await list(staff.token);
  assert.equal(answer.status, 200);
  assert.equal(answer.body.employers.length, 2);
  const shown = answer.body.employers.find((e: { id: string }) => e.id === boss.id);
  assert.deepEqual(shown, {
    id: boss.id,
    login_email: 'pat@acmebakery.example',
    company_name: 'Acme Bakery',
    employer_status: 'verified',
    employer_note: null,
    requested_at: requested,
    reviewed_at: reviewed,
    company: {
      website: 'https://acmebakery.example/about', industry: 'Food and drink', description: 'A family bakery.\nWe hire students every summer.',
      company_size: '1-10', headquarters: 'Worcester, MA', contact_name: 'Pat Baker', business_email: 'jobs@acmebakery.example',
      contact_phone: '(508) 555-0134', attested_at: attested,
    },
    job_counts: { draft: 2, pending: 1, open: 1, paused: 1, closed: 1, rejected: 1 },
    company_version: 1,
    flags: [],
  });
  const theirs = answer.body.employers.find((e: { id: string }) => e.id === other.id);
  assert.deepEqual(theirs.job_counts, { draft: 0, pending: 1, open: 0, paused: 0, closed: 0, rejected: 0 });
  // an employer with no company profile yet: every company box is null, and its version is 0
  assert.deepEqual(Object.values(theirs.company), [null, null, null, null, null, null, null, null, null]);
  assert.equal(theirs.company_version, 0);
});

test('employers: ?status= picks one state (waiting ones oldest request first); no status gives every employer', async () => {
  const staff = admin();
  const newest = employer('awaiting', { company_name: 'Newest Co', employer_requested_at: ago(2 * HOUR) });
  const oldest = employer('awaiting', { company_name: 'Oldest Co', employer_requested_at: ago(72 * HOUR) });
  const middle = employer('awaiting', { company_name: 'Middle Co', employer_requested_at: ago(24 * HOUR) });
  const verified = employer('verified', { company_name: 'Verified Co' });
  const rejected = employer('rejected', { company_name: 'Rejected Co', employer_note: 'Add a website' });
  const suspended = employer('suspended', { company_name: 'Suspended Co', employer_note: 'Scam reports' });
  student();

  const names = (answer: { body: { employers: { company_name: string }[] } }) => answer.body.employers.map((e) => e.company_name);
  assert.deepEqual(names(await list(staff.token, '?status=awaiting')), ['Oldest Co', 'Middle Co', 'Newest Co']);
  assert.deepEqual(names(await list(staff.token, '?status=verified')), ['Verified Co']);
  assert.deepEqual(names(await list(staff.token, '?status=rejected')), ['Rejected Co']);
  assert.deepEqual(names(await list(staff.token, '?status=suspended')), ['Suspended Co']);

  // every employer (an empty status too), and only employers
  for (const query of ['', '?status=']) {
    const every = await list(staff.token, query);
    assert.equal(every.status, 200);
    assert.deepEqual(every.body.employers.map((e: { id: string }) => e.id).sort(),
      [newest.id, oldest.id, middle.id, verified.id, rejected.id, suspended.id].sort());
  }

  // anything else is a 400 that names the filter
  for (const query of ['?status=pending', '?status=AWAITING', '?status=awaiting&status=verified', '?status=awaiting,verified']) {
    const answer = await list(staff.token, query);
    assert.equal(answer.status, 400, query);
    assert.equal(answer.body.field, 'status');
  }

  // a state with nobody in it: an empty list
  tables.profiles = tables.profiles!.filter((p) => p.employer_status !== 'suspended');
  assert.deepEqual((await list(staff.token, '?status=suspended')).body, { employers: [] });
});

test('employers: flags point out what to check by hand, using only the CONFIRMED login email', async () => {
  const staff = admin();
  // nothing stands out: login email at the website's domain, a website, the box ticked, a unique name.
  // Its business email is a Gmail address, which flags nothing (nobody checked it)
  const clean = employer('awaiting', { company_name: 'Clean Co' });
  addCompany(clean.id, { business_email: 'cleanco@gmail.com' });
  // a login email inside the website's domain (or the other way round) counts as the same site
  const campus = employer('awaiting', { company_name: 'Campus Lab' }, 'pat@cs.school.edu');
  addCompany(campus.id, { website: 'https://www.school.edu/cs/lab' });
  // a free email address. Its business email matches the website, which changes nothing
  const free = employer('awaiting', { company_name: 'Free Mail Bakery' }, 'acmebakery@gmail.com');
  addCompany(free.id, { business_email: 'jobs@acmebakery.example' });
  // a work email at another domain than the website
  const elsewhere = employer('awaiting', { company_name: 'Elsewhere Co' }, 'pat@other.example');
  addCompany(elsewhere.id, { business_email: 'jobs@acmebakery.example' });
  // no website yet, and the box never ticked (no company profile at all)
  const empty = employer('awaiting', { company_name: 'Empty Co' });
  // a company profile with a website, but the box was never ticked
  const unticked = employer('awaiting', { company_name: 'Unticked Co' });
  addCompany(unticked.id, { attested_at: null });
  // the same name as a verified employer, typed with other capitals, spaces, and full-width letters
  const real = employer('verified', { company_name: 'Acme Bakery' });
  addCompany(real.id);
  const copycat = employer('awaiting', { company_name: '  ACME   bakery ' });
  addCompany(copycat.id);
  const wide = employer('rejected', { company_name: 'Ａｃｍｅ Bakery', employer_note: 'Is this you?' });
  addCompany(wide.id);
  // a name mixing Latin and Cyrillic ("Gооgle" with two Cyrillic o's). A name all in one other
  // alphabet, or Latin with Chinese characters, is fine
  const lookalike = employer('awaiting', { company_name: 'Gооgle' });
  addCompany(lookalike.id);
  const cyrillic = employer('awaiting', { company_name: 'Пекарня' });
  addCompany(cyrillic.id);
  const chinese = employer('awaiting', { company_name: 'Acme 東京' });
  addCompany(chinese.id);
  // no login email on the account at all
  const noEmail = employer('awaiting', { company_name: 'No Email Co' }, null);
  addCompany(noEmail.id);
  // an all-Cyrillic look-alike of a verified name ("Асме Вакеrу": no Latin letter but the r, so it
  // doesn't "mix alphabets" in a way that hides it) (the security re-review of P4, B3)
  const cyrillicCopy = employer('awaiting', { company_name: 'Асме Вакеrу' });
  addCompany(cyrillicCopy.id);
  // a website with another name hidden inside its address
  const hiddenSite = employer('awaiting', { company_name: 'Hidden Site Co' }, 'pat@evil.io');
  addCompany(hiddenSite.id, { website: 'https://acmebakery.com.evil.io/' });

  const answer = await list(staff.token);
  assert.equal(answer.status, 200);
  const flagsOf = (user: { id: string }) => answer.body.employers.find((e: { id: string }) => e.id === user.id).flags as string[];
  const has = (user: { id: string }, pattern: RegExp) => assert.ok(flagsOf(user).some((flag) => pattern.test(flag)), `${pattern} in ${JSON.stringify(flagsOf(user))}`);

  for (const user of [clean, campus, real, cyrillic, chinese]) assert.deepEqual(flagsOf(user), [], profileOf(user.id).company_name as string);

  // a free address is one flag (not also "doesn't match the website": it never could)
  assert.equal(flagsOf(free).length, 1);
  has(free, /free email address \(gmail\.com\)/);
  assert.deepEqual(flagsOf(elsewhere), ['Login email\'s domain (other.example) doesn\'t match the website\'s (acmebakery.example)']);
  has(empty, /^No website yet$/);
  has(empty, /Never ticked the box/);
  assert.equal(flagsOf(empty).length, 2);
  assert.equal(flagsOf(unticked).length, 1);
  has(unticked, /Never ticked the box saying they're 18 or older/);
  assert.deepEqual(flagsOf(copycat), ['Same name as an employer that\'s already verified ("Acme Bakery")']);
  has(wide, /Same name as an employer that's already verified/);
  assert.deepEqual(flagsOf(lookalike), ['Company name mixes alphabets (Latin and Cyrillic), a trick to look like another name']);
  has(noEmail, /No login email/);
  has(cyrillicCopy, /^Same name as an employer that's already verified \("Acme Bakery"\)$/);
  assert.deepEqual(flagsOf(hiddenSite), [
    'Website\'s address (acmebakery.com.evil.io) has "acmebakery.com" inside it, but it really goes to evil.io: a trick to look like another site',
  ]);
});


// ---------- POST /api/admin/employers/:id/status: verify ----------

test('verify: calls set_employer_status with who did it, opens no listing, and forgets Opportunities\' copy', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  addCompany(boss.id);
  const draft = addListing(boss.id, { status: 'draft' });
  const waiting = addListing(boss.id, { status: 'pending', submitted_at: ago(HOUR) });
  // Opportunities keeps a copy for 5 minutes: a job that opens behind the server's back isn't in it
  await onOpportunities();
  const sneaky = addImportedJob();
  assert.ok(!(await onOpportunities()).includes(sneaky.id as string));

  const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: 1 });
  assert.equal(answer.status, 200);
  // the function got the employer, the state, no note, the admin from the login token, and the
  // version of the company profile the admin read
  assert.deepEqual(rpcCalls, [{
    name: 'set_employer_status',
    args: { target_id: boss.id, new_status: 'verified', admin_note: null, acting_admin: staff.id, seen_company_version: 1 },
  }]);
  // the employer, re-read in the list's shape
  assert.equal(answer.body.hidden, 0);
  assert.equal(answer.body.employer.id, boss.id);
  assert.equal(answer.body.employer.employer_status, 'verified');
  assert.equal(answer.body.employer.login_email, 'pat@acmebakery.example');
  assert.deepEqual(answer.body.employer.job_counts, { draft: 1, pending: 1, open: 0, paused: 0, closed: 0, rejected: 0 });
  assert.deepEqual(answer.body.employer.flags, []);
  // verifying opens nothing: each listing still needs approving on its own
  assert.equal(jobOf(draft.id).status, 'draft');
  assert.equal(jobOf(waiting.id).status, 'pending');
  assert.ok(!tables.jobs!.some((j) => j.posted_by === boss.id && j.status === 'open'));
  // what the admin did is written down
  assert.deepEqual(tables.admin_actions!.map((a) => [a.action, a.admin_id, a.employer_id, a.employer_email]), [['employer-verified', staff.id, boss.id, null]]);
  // and the kept copy was forgotten
  assert.ok((await onOpportunities()).includes(sneaky.id as string));
});

test('verify: only status, note and company_version are read from the body; a note is optional and cleaned', async () => {
  const staff = admin();
  const other = admin();
  // (no company profile yet: its version is 0)
  const boss = employer('awaiting');
  const answer = await setStatus(staff.token, boss.id, {
    status: 'verified', note: '  Checked the\nwebsite and phone.  ', company_version: 0,
    acting_admin: other.id, target_id: other.id, new_status: 'suspended', seen_company_version: 7,
  });
  assert.equal(answer.status, 200);
  assert.deepEqual(rpcCalls[0]!.args, {
    target_id: boss.id, new_status: 'verified', admin_note: 'Checked the website and phone.', acting_admin: staff.id, seen_company_version: 0,
  });
  assert.equal(profileOf(boss.id).employer_status, 'verified');
});

test('verify: needs the company_version the admin read (a whole number); rejecting and suspending don\'t', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  addCompany(boss.id);
  for (const version of [undefined, null, '1', 1.5, -1, true, [1]]) {
    const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: version });
    assert.equal(answer.status, 400, JSON.stringify(version));
    assert.equal(answer.body.field, 'company_version');
  }
  assert.equal(rpcCalls.length, 0);
  assert.equal(profileOf(boss.id).employer_status, 'awaiting');

  // rejecting needs none, and sends none to the function
  const answer = await setStatus(staff.token, boss.id, { status: 'rejected', note: 'Add your phone number', company_version: 99 });
  assert.equal(answer.status, 200);
  assert.equal(rpcCalls[0]!.args.seen_company_version, null);
});

test('verify: if the company profile changed while the admin was reading it, nothing changes (409)', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  addCompany(boss.id);
  // the admin reads the list: version 1
  const seen = (await list(staff.token, '?status=awaiting')).body.employers[0];
  assert.equal(seen.company_version, 1);
  // meanwhile the employer changes their website (the database raises the version)
  Object.assign(tables.employer_profiles![0]!, { website: 'https://somewhere-else.example/', version: 2 });

  const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: seen.company_version });
  assert.equal(answer.status, 409);
  assert.deepEqual(answer.body, { error: 'This company\'s profile changed while you were reading it. Reload to see the new version.', reason: 'changed' });
  assert.equal(rpcCalls[0]!.args.seen_company_version, 1);
  assert.equal(profileOf(boss.id).employer_status, 'awaiting');
  assert.equal(tables.admin_actions!.length, 0);

  // after reloading, the admin sees version 2 (and the new website), and verifying that works
  const now = (await list(staff.token, '?status=awaiting')).body.employers[0];
  assert.equal(now.company_version, 2);
  assert.equal(now.company.website, 'https://somewhere-else.example/');
  assert.equal((await setStatus(staff.token, boss.id, { status: 'verified', company_version: 2 })).status, 200);
  assert.equal(profileOf(boss.id).employer_status, 'verified');

  // no company profile counts as version 0: one made while the admin read "0" is a change too
  const late = employer('awaiting', { company_name: 'Late Co' });
  addCompany(late.id);
  assert.equal((await setStatus(staff.token, late.id, { status: 'verified', company_version: 0 })).status, 409);
  assert.equal(profileOf(late.id).employer_status, 'awaiting');
});


// ---------- notes ----------

test('notes: rejecting or suspending needs a note (at most 500 letters); verifying doesn\'t', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  const bad = [undefined, null, '', '   ', '​​', 42, ['Add a website'], { text: 'x' }, 'x'.repeat(501), 'Add a website \ud800'];
  for (const status of ['rejected', 'suspended']) {
    for (const note of bad) {
      const answer = await setStatus(staff.token, boss.id, { status, note });
      assert.equal(answer.status, 400, `${status} with ${JSON.stringify(note)}`);
      assert.equal(answer.body.field, 'note');
      assert.equal(typeof answer.body.error, 'string');
    }
  }
  // a state that isn't one an admin sets
  for (const status of [undefined, 'awaiting', 'approved', 'VERIFIED', 1]) {
    const answer = await setStatus(staff.token, boss.id, { status, note: 'A reason' });
    assert.equal(answer.status, 400, String(status));
    assert.equal(answer.body.field, 'status');
  }
  // no body at all
  assert.equal((await call('POST', `/api/admin/employers/${boss.id}/status`, { token: staff.token })).body.field, 'status');
  assert.equal(rpcCalls.length, 0);
  assert.equal(profileOf(boss.id).employer_status, 'awaiting');

  // 500 letters is fine (an emoji counts as one), and the note is what the employer sees
  const long = '\u{1F950}'.repeat(500);
  const answer = await setStatus(staff.token, boss.id, { status: 'rejected', note: long });
  assert.equal(answer.status, 200);
  assert.equal(profileOf(boss.id).employer_note, long);
  assert.equal(answer.body.employer.employer_note, long);
  assert.equal(answer.body.employer.employer_status, 'rejected');
});


// ---------- reject and suspend: listings taken down ----------

test('suspend: every listing students could reach or that waits for review is taken down, with tracker links cleared by job id', async () => {
  const staff = admin();
  const boss = employer('verified');
  addCompany(boss.id);
  const link = 'https://acmebakery.example/apply';
  const open = addListing(boss.id, { status: 'open', version: 1, approved_version: 1, approved_at: ago(HOUR) });
  const paused = addListing(boss.id, { status: 'paused', version: 1, approved_version: 1 });
  const closed = addListing(boss.id, { status: 'closed', version: 1, approved_version: 1 });
  const waiting = addListing(boss.id, { status: 'pending' });
  const draft = addListing(boss.id, { status: 'draft' });
  const fixMe = addListing(boss.id, { status: 'rejected', review_note: 'Say what the pay is' });
  // another employer's live listing, and an imported job with the very same apply link
  const other = employer('verified', { company_name: 'Other Co' }, 'lee@otherco.example');
  const theirs = addListing(other.id, { status: 'open', version: 1, approved_version: 1, apply_url: 'https://otherco.example/apply' });
  const imported = addImportedJob({ apply_url: link });
  // students saved some of them on their trackers
  const kid = student();
  const savedOpen = addTrackerCard(kid.id, open.id as string, link);
  const savedPaused = addTrackerCard(kid.id, paused.id as string, link);
  const savedImported = addTrackerCard(kid.id, imported.id as string, link);
  const savedTheirs = addTrackerCard(kid.id, theirs.id as string, 'https://otherco.example/apply');
  // Opportunities' kept copy has the live listing in it
  assert.ok((await onOpportunities()).includes(open.id as string));

  const note = 'Students reported messages asking for money';
  const answer = await setStatus(staff.token, boss.id, { status: 'suspended', note });
  assert.equal(answer.status, 200);
  assert.deepEqual(rpcCalls[0]!.args, { target_id: boss.id, new_status: 'suspended', admin_note: note, acting_admin: staff.id, seen_company_version: null });
  assert.equal(answer.body.hidden, 4);
  assert.equal(answer.body.employer.employer_status, 'suspended');
  assert.equal(answer.body.employer.employer_note, note);
  assert.deepEqual(answer.body.employer.job_counts, { draft: 1, pending: 0, open: 0, paused: 0, closed: 0, rejected: 5 });

  // live, paused, closed and waiting listings: taken down, with the note
  for (const job of [open, paused, closed, waiting]) {
    assert.equal(jobOf(job.id).status, 'rejected');
    assert.equal(jobOf(job.id).review_note, note);
    assert.equal(jobOf(job.id).reviewed_by, staff.id);
  }
  // a draft stays a draft, and an older "needs changes" keeps its own note
  assert.equal(jobOf(draft.id).status, 'draft');
  assert.equal(jobOf(fixMe.id).review_note, 'Say what the pay is');
  // nobody else's listings change
  assert.equal(jobOf(theirs.id).status, 'open');
  assert.equal(jobOf(imported.id).status, 'open');

  // their links came off students' trackers (the cards stay); the imported job with the same link keeps it
  assert.equal(savedOpen.link, null);
  assert.equal(savedPaused.link, null);
  assert.equal(savedImported.link, link);
  assert.equal(savedTheirs.link, 'https://otherco.example/apply');
  assert.equal(tables.applications!.length, 4);

  assert.deepEqual(tables.admin_actions!.map((a) => [a.action, a.admin_id, a.employer_id, a.note, a.employer_email]),
    [['employer-suspended', staff.id, boss.id, note, 'pat@acmebakery.example']]);
  // students stop seeing the listing right away (the kept copy was forgotten)
  const shown = await onOpportunities();
  assert.ok(!shown.includes(open.id as string));
  assert.ok(shown.includes(imported.id as string));
  assert.ok(shown.includes(theirs.id as string));
});

test('reject: an awaiting employer\'s waiting listings are taken down; drafts stay; Opportunities\' copy is forgotten', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  const waiting = addListing(boss.id, { status: 'pending' });
  const draft = addListing(boss.id, { status: 'draft' });
  // Opportunities keeps a copy for 5 minutes: a job that opens behind the server's back isn't in it
  await onOpportunities();
  const sneaky = addImportedJob();
  assert.ok(!(await onOpportunities()).includes(sneaky.id as string));

  const answer = await setStatus(staff.token, boss.id, { status: 'rejected', note: 'We couldn\'t find your bakery online' });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.hidden, 1);
  assert.equal(answer.body.employer.employer_status, 'rejected');
  assert.equal(answer.body.employer.employer_note, 'We couldn\'t find your bakery online');
  assert.equal(jobOf(waiting.id).status, 'rejected');
  assert.equal(jobOf(draft.id).status, 'draft');
  assert.equal(tables.admin_actions![0]!.action, 'employer-rejected');
  assert.equal(tables.admin_actions![0]!.employer_email, 'pat@acmebakery.example');
  // the kept copy was forgotten (the security re-review of P4)
  assert.ok((await onOpportunities()).includes(sneaky.id as string));
});

test('lifting a suspension (verifying again) reopens nothing and clears the old reason', async () => {
  const staff = admin();
  const boss = employer('suspended', { employer_note: 'Scam reports' });
  const takenDown = addListing(boss.id, { status: 'rejected', review_note: 'Scam reports', approved_at: ago(2 * HOUR) });
  const draft = addListing(boss.id, { status: 'draft' });

  const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: 0 });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.hidden, 0);
  assert.equal(answer.body.employer.employer_status, 'verified');
  assert.equal(answer.body.employer.employer_note, null);
  // every listing stays where it was: each one has to be sent for review and approved again
  assert.equal(jobOf(takenDown.id).status, 'rejected');
  assert.equal(jobOf(draft.id).status, 'draft');
  assert.ok(!tables.jobs!.some((j) => j.status === 'open'));
  assert.equal(tables.admin_actions![0]!.action, 'employer-verified');
});


// ---------- who can be reviewed ----------

test('status: an id that isn\'t an employer is a 404; not even an id never reaches the database', async () => {
  const staff = admin();
  const kid = student();
  const otherAdmin = admin();
  for (const id of [randomUUID(), kid.id, otherAdmin.id]) {
    const answer = await setStatus(staff.token, id, { status: 'suspended', note: 'Scam' });
    assert.equal(answer.status, 404, id);
    assert.deepEqual(answer.body, { error: 'No employer with that id' });
  }
  assert.equal(rpcCalls.length, 3);
  rpcCalls.length = 0;
  for (const id of ['not-an-id', '123', `${randomUUID()}x`, 'DROP TABLE profiles']) {
    assert.equal((await setStatus(staff.token, encodeURIComponent(id), { status: 'verified' })).status, 404, id);
  }
  assert.equal(rpcCalls.length, 0);
  assert.equal(profileOf(kid.id).role, 'student');
  assert.equal(tables.admin_actions!.length, 0);
});

test('status: an admin can\'t review their own account (403)', async () => {
  const staff = admin();
  const answer = await setStatus(staff.token, staff.id, { status: 'verified', company_version: 0 });
  assert.equal(answer.status, 403);
  assert.deepEqual(answer.body, { error: 'You can\'t review your own account' });
  assert.equal(profileOf(staff.id).role, 'admin');
  assert.equal(tables.admin_actions!.length, 0);
});


// ---------- when the database fails ----------

test('when the database fails, the answer is a generic 500 that never says why', async () => {
  const staff = admin();
  const boss = employer('awaiting');
  addCompany(boss.id);

  // reading the list
  for (const table of ['employer_profiles', 'jobs']) {
    brokenTables.add(table);
    const answer = await list(staff.token, '?status=awaiting');
    assert.equal(answer.status, 500, table);
    assert.deepEqual(answer.body, { error: 'Database error' });
    brokenTables.delete(table);
  }

  // the database function failing in a way the route doesn't expect
  for (const failure of [rpcError('XX000', 'connection to the server was lost', 500), rpcError('P0001', 'Unknown employer status verified')]) {
    registerRpc('set_employer_status', () => { throw failure; });
    const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: 1 });
    assert.equal(answer.status, 500);
    assert.deepEqual(answer.body, { error: 'Database error' });
  }
  assert.equal(profileOf(boss.id).employer_status, 'awaiting');

  // the change worked, but reading the employer back failed: the answer still says it worked
  registerRpc('set_employer_status', (args) => {
    const hidden = fakeSetEmployerStatus(args);
    brokenTables.add('employer_profiles');
    return hidden;
  });
  const answer = await setStatus(staff.token, boss.id, { status: 'verified', company_version: 1 });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body, { employer: null, hidden: 0 });
  assert.equal(profileOf(boss.id).employer_status, 'verified');
});

// ---------- Listings ----------

const adminJob = (token: string, method: string, id: unknown, action = '', body?: unknown) =>
  call(method, `/api/admin/jobs/${id}${action}`, { token, body });

function completeListing(owner: string, fields: Row = {}) {
  return addListing(owner, {
    description: 'Help stock shelves and pack orders.', paid: true, min_age: 16,
    status: 'pending', version: 3, ...fields,
  });
}

test('listings queue shows only employer jobs and is restricted to admins', async () => {
  const waiting = employer('awaiting');
  const job = completeListing(waiting.id);
  addListing(waiting.id);
  addImportedJob({ status: 'pending' });
  const paths = [
    ['GET', '/api/admin/jobs'],
    ['POST', `/api/admin/jobs/${job.id}/approve`],
    ['POST', `/api/admin/jobs/${job.id}/reject`],
    ['PATCH', `/api/admin/jobs/${job.id}`],
    ['DELETE', `/api/admin/jobs/${job.id}`],
    ['GET', '/api/admin/reports'],
    ['POST', `/api/admin/reports/${randomUUID()}/resolve`],
  ] as const;
  const nonAdmins = [student(), waiting, employer('verified'), employer('rejected'), employer('suspended')];
  for (const [method, path] of paths) {
    assert.equal((await call(method, path)).status, 401, `guest ${method} ${path}`);
    for (const person of nonAdmins) {
      assert.equal((await call(method, path, { token: person.token })).status, 403, `non-admin ${method} ${path}`);
    }
  }
  assert.equal(rpcCalls.length, 0);
  const answer = await call('GET', '/api/admin/jobs', { token: admin().token });
  assert.equal(answer.status, 200);
  assert.deepEqual(answer.body.jobs.map((item: Row) => item.id), [job.id]);
  assert.equal(answer.body.jobs[0].employer.id, waiting.id);
  assert.equal(answer.body.jobs[0].version, 3);
});

test('approval needs the version seen, a verified company and a different admin', async () => {
  const staff = admin();
  const waiting = employer('awaiting');
  const verified = employer('verified');
  const own = completeListing(staff.id);
  const unverified = completeListing(waiting.id);
  const job = completeListing(verified.id);
  assert.equal((await adminJob(staff.token, 'POST', job.id, '/approve', { version: 2 })).status, 409);
  assert.equal((await adminJob(staff.token, 'POST', unverified.id, '/approve', { version: 3 })).body.reason, 'unverified');
  assert.equal((await adminJob(staff.token, 'POST', own.id, '/approve', { version: 3 })).status, 403);
  assert.equal(tables.admin_actions!.length, 0);
  assert.ok(!(await onOpportunities()).includes(String(job.id)));

  const approved = await adminJob(staff.token, 'POST', job.id, '/approve', { version: 3 });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.job.status, 'open');
  assert.equal(approved.body.job.approved_version, 3);
  assert.ok(job.approved_at);
  assert.equal(job.posted_at, job.approved_at);
  assert.equal(tables.admin_actions![0]!.action, 'job-approved');
  assert.ok((await onOpportunities()).includes(String(job.id)));
});

test('admin edit retains shown status, advances the approved content and logs the change', async () => {
  const staff = admin();
  const job = completeListing(employer('verified').id, { status: 'open', approved_version: 3, approved_at: ago(HOUR) });
  assert.equal((await adminJob(staff.token, 'PATCH', job.id, '', { version: 2, fields: { title: 'Packing Assistant' } })).status, 409);
  const invalid = await adminJob(staff.token, 'PATCH', job.id, '', { version: 3, fields: { description: 'Contact us at jobs@example.com' } });
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.field, 'description');

  const updated = await adminJob(staff.token, 'PATCH', job.id, '', {
    version: 3, fields: { title: 'Packing Assistant', status: 'closed', posted_by: staff.id },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.job.status, 'open');
  assert.equal(updated.body.job.title, 'Packing Assistant');
  assert.equal(updated.body.job.version, 4);
  assert.equal(updated.body.job.approved_version, 4);
  assert.deepEqual(updated.body.job.changed_fields, []);
  assert.equal(tables.admin_actions![0]!.action, 'job-edited');
  assert.equal(tables.admin_actions![0]!.job_version, 4);
});

test('admin edit refuses to overwrite a deadline change that kept the same version', async () => {
  const staff = admin();
  const job = completeListing(employer('verified').id, { status: 'open', approved_version: 3, approved_at: ago(HOUR) });
  const deadline = new Date(Date.now() + 2 * 24 * HOUR).toISOString().slice(0, 10);
  const concurrentDeadline = new Date(Date.now() + 3 * 24 * HOUR).toISOString().slice(0, 10);
  afterNextRead.jobs = () => { job.deadline = concurrentDeadline; };
  const stale = await adminJob(staff.token, 'PATCH', job.id, '', { version: 3, fields: { deadline } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.reason, 'changed');
  assert.equal(jobOf(job.id).deadline, concurrentDeadline);
  assert.equal(jobOf(job.id).version, 3);
  assert.equal(tables.admin_actions!.length, 0);
});

test('takedown and delete clear tracker links by listing id only', async () => {
  const staff = admin();
  const owner = employer('verified');
  const learner = student();
  const job = completeListing(owner.id, { status: 'open', approved_version: 3, approved_at: ago(HOUR) });
  const second = completeListing(owner.id);
  const imported = addImportedJob({ apply_url: job.apply_url });
  const removed = addTrackerCard(learner.id, String(job.id), String(job.apply_url));
  const deleted = addTrackerCard(learner.id, String(second.id), String(job.apply_url));
  const kept = addTrackerCard(learner.id, String(imported.id), String(job.apply_url));
  const answer = await adminJob(staff.token, 'POST', job.id, '/reject', { note: 'The Apply link changed.' });
  assert.equal(answer.status, 200);
  assert.equal(answer.body.job.status, 'rejected');
  assert.equal(removed.link, null);
  assert.equal((await adminJob(staff.token, 'DELETE', second.id)).status, 204);
  assert.equal((await adminJob(staff.token, 'DELETE', second.id)).status, 404);
  assert.equal((await adminJob(staff.token, 'DELETE', imported.id)).status, 404);
  assert.equal(tables.applications!.find((row) => row.id === deleted.id)?.link, null);
  assert.equal(tables.applications!.find((row) => row.id === kept.id)?.link, job.apply_url);
  assert.deepEqual(tables.admin_actions!.map((row) => row.action), ['job-rejected', 'job-deleted']);
  assert.equal(tables.admin_actions![1]!.job_id, null);
  assert.equal(tables.admin_actions![1]!.label, second.title);
});

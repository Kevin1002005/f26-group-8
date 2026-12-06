// Tests for Opportunities' kept copy of the open jobs (openJobs / forgetOpenJobs in jobs.ts),
// with the copy turned ON (routes.test.ts turns it off). They check that a change (like deleting an
// employer's account) shows up right away, and that changes can't make the server load every job
// many times at once. Against the fake Supabase (fake-supabase.ts): no real database.
// run them:   cd backend  &&  npm test
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { startFakeSupabase, resetFake, newUser, addProfile, tables, reads, afterNextRead, holdReads, mostInFlight } from './fake-supabase.js';

// the fake has to be running before jobs.ts is loaded (db.ts reads SUPABASE_URL right away),
// and the kept copy lasts 5 minutes, like on the real site
const fake = await startFakeSupabase();
process.env.SUPABASE_URL = fake.url;
process.env.SUPABASE_SECRET_KEY = 'not-a-real-key';
process.env.JOBS_CACHE_SECONDS = '300';
const { default: jobsRouter, openJobs, forgetOpenJobs } = await import('./jobs.js');
const { default: accountRouter } = await import('./account.js');

const app = express();
app.use(express.json());
app.use('/api/jobs', jobsRouter);
app.use('/api/account', accountRouter);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(async () => {
  server.close();
  await fake.stop();
});
beforeEach(() => {
  resetFake();
  // each test starts with nothing kept
  forgetOpenJobs();
});

async function call(method: string, path: string, token?: string, body?: unknown) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

// an open job put straight into the fake table
function addOpenJob(fields: Record<string, unknown> = {}) {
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

// the ids a student sees on Opportunities
async function opportunities(token: string): Promise<string[]> {
  const answer = await call('GET', '/api/jobs/for-me', token);
  assert.equal(answer.status, 200);
  return answer.body.jobs.map((j: { id: string }) => j.id);
}

test('the copy really is kept: a job added behind the server\'s back doesn\'t show until it\'s forgotten', async () => {
  const reader = newUser();
  addProfile(reader.id, { role: 'student' });
  addOpenJob();
  await opportunities(reader.token);
  const sneaky = addOpenJob();
  assert.ok(!(await opportunities(reader.token)).includes(sneaky.id));
  forgetOpenJobs();
  assert.ok((await opportunities(reader.token)).includes(sneaky.id));
});

// (Anthony's test that posting, changing, closing, and deleting a job through the JB5 routes shows
// right away was here. Those routes were removed on 2026-12-05; the employer portal's listing
// routes get the same test when they're built, packages P5 and P8)
test('deleting an employer\'s account takes their open listings off Opportunities right away (account.ts)', async () => {
  const reader = newUser();
  addProfile(reader.id, { role: 'student' });
  const boss = newUser();
  addProfile(boss.id, { role: 'employer', company_name: 'Acme', employer_verified: true });
  // an approved, open listing of theirs, and an imported job
  const listing = addOpenJob({ source: 'employer', posted_by: boss.id, external_id: null, organization: 'Acme', version: 1, approved_version: 1 });
  const other = addOpenJob();
  // Opportunities now keeps a copy with the listing in it, for 5 minutes
  assert.ok((await opportunities(reader.token)).includes(listing.id));

  assert.equal((await call('DELETE', '/api/account', boss.token)).status, 204);
  // the listing went with the account (jobs.posted_by is "on delete cascade")...
  assert.equal(tables.jobs!.some((j) => j.id === listing.id), false);
  // ...and the kept copy was forgotten, so students stop seeing it on the next request
  const shown = await opportunities(reader.token);
  assert.ok(!shown.includes(listing.id));
  assert.ok(shown.includes(other.id));
});

test('a change while the jobs are loading isn\'t lost: the old load isn\'t kept', async () => {
  addOpenJob();
  let added: { id: string } | null = null;
  // right after the load has read the jobs (but before it's done), a job opens
  afterNextRead.jobs = () => {
    added = addOpenJob();
    forgetOpenJobs();
  };

  const first = await openJobs();
  assert.ok(first);
  // the load that was already running gives what it read (it started before the change)
  assert.ok(!first.jobs.some((j) => j.job.id === added!.id));
  // but it wasn't kept: the next ask loads again and sees the new job
  const second = await openJobs();
  assert.ok(second!.jobs.some((j) => j.job.id === added!.id));
});

// waits (a little at a time, up to 2 seconds) until check() is true
async function waitUntil(check: () => boolean) {
  for (let i = 0; i < 200 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 10));
  assert.ok(check(), 'gave up waiting');
}

test('many changes in a row never load every job more than once at a time', async () => {
  addOpenJob();
  // the first load reads, and the fake holds its answer back, so it's "still running"
  let release!: () => void;
  holdReads.jobs = new Promise((resolve) => { release = resolve; });
  const first = openJobs();
  const asks: Promise<unknown>[] = [];
  let lastJob: { id: string };
  let last: ReturnType<typeof openJobs>;
  // try/finally: if a check in here fails, the held answer is still let go, so the loads finish
  // and nothing is left stuck for a test added after this one
  try {
    await waitUntil(() => reads.jobs === 1);

    // like an employer saving an open job 20 times while that load runs, with Opportunities
    // asked after each save, and then one more job opening
    for (let i = 0; i < 20; i++) {
      forgetOpenJobs();
      asks.push(openJobs());
    }
    lastJob = addOpenJob();
    forgetOpenJobs();
    last = openJobs();

    // nothing else has started reading: the next load waits for the first one to finish
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.equal(reads.jobs, 1);
  } finally {
    delete holdReads.jobs;
    release();
  }
  const [firstAnswer, lastAnswer] = await Promise.all([first, last]);
  await Promise.all(asks);

  // the first load read before the last job opened, so it doesn't have it...
  assert.ok(!firstAnswer!.jobs.some((j) => j.job.id === lastJob.id));
  // ...but the answer to the last ask does: it came from the one load that waited behind it
  assert.ok(lastAnswer!.jobs.some((j) => j.job.id === lastJob.id));
  // two loads in all, and never two reading at the same time.
  // (before this was fixed, every save-then-ask started its own full load, all at once: 22 here)
  assert.equal(reads.jobs, 2);
  assert.equal(mostInFlight.jobs, 1);
});

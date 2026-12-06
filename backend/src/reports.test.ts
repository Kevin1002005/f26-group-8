// Check the HTTP contract against a fake Supabase. The SQL migration rehearsal
// can exercise the report threshold and database permissions separately.
import { after, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { addProfile, addRow, newUser, registerRpc, resetFake, rpcCalls, startFakeSupabase } from './fake-supabase.js';

const fake = await startFakeSupabase();
process.env.SUPABASE_URL = fake.url;
process.env.SUPABASE_SECRET_KEY = 'not-a-real-key';
const { default: publicReports } = await import('./reports.js');
const { default: adminReports } = await import('./reports-admin.js');
const { authenticateToken, requireRole } = await import('./middleware.js');

const app = express();
app.use(express.json());
app.use('/reports', publicReports);
app.use('/admin/reports', authenticateToken, requireRole('admin'), adminReports);
const server = app.listen(0);
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

after(async () => {
  server.close();
  await fake.stop();
});
beforeEach(resetFake);

async function call(path: string, token?: string, body?: unknown) {
  const response = await fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

test('reporting needs a login and keeps the account ID and decisions on the server', async () => {
  const student = newUser();
  const job = crypto.randomUUID();
  const id = crypto.randomUUID();
  registerRpc('file_job_report', () => ({ id, created: rpcCalls.length === 1, hidden: true }));

  assert.equal((await call('/reports', undefined, { job_id: job, reason: 'scam' })).status, 401);
  assert.equal((await call('/reports', student.token, { job_id: job, reason: 'unknown' })).status, 400);
  assert.equal((await call('/reports', student.token, { job_id: job, reason: 'scam', details: 'x'.repeat(1001) })).status, 400);
  assert.equal((await call('/reports', student.token, { job_id: 'bad-id', reason: 'scam' })).status, 404);
  assert.equal(rpcCalls.length, 0);

  const data = { job_id: job, reason: 'scam', details: '  Test report  ', reporter_id: crypto.randomUUID() };
  assert.deepEqual(await call('/reports', student.token, data), { status: 201, body: { report: { id } } });
  assert.deepEqual(await call('/reports', student.token, data), { status: 200, body: { report: { id } } });
  assert.deepEqual(rpcCalls[0]?.args, {
    target_job: job, acting_reporter: student.id, report_reason: 'scam', report_details: 'Test report',
  });
});

test('a hidden listing is unavailable and a reporter over the daily cap gets 429', async () => {
  const student = newUser();
  const body = { job_id: crypto.randomUUID(), reason: 'wrong-details' };
  registerRpc('file_job_report', () => null);
  assert.equal((await call('/reports', student.token, body)).status, 404);
  registerRpc('file_job_report', () => ({ limited: true }));
  assert.equal((await call('/reports', student.token, body)).status, 429);
});

test('the report queue and moderation are admin-only and the response omits the reporter ID', async () => {
  const admin = newUser();
  const student = newUser();
  const employer = newUser();
  addProfile(admin.id, { role: 'admin' });
  addProfile(student.id, { role: 'student' });
  addProfile(employer.id, { role: 'employer' });
  const job = addRow('jobs', { status: 'pending', source: 'employer', posted_by: employer.id });
  const report = addRow('job_reports', {
    job_id: job.id, job_title: 'An imported title snapshot', organization: 'Bakery',
    reporter_id: student.id, reason: 'scam', resolved_at: null,
  });
  const resolve = '/admin/reports/' + report.id + '/resolve';

  assert.equal((await call('/admin/reports')).status, 401);
  for (const account of [student, employer]) {
    assert.equal((await call('/admin/reports', account.token)).status, 403);
    assert.equal((await call(resolve, account.token, { resolution: 'no-problem' })).status, 403);
  }
  const shown = await call('/admin/reports', admin.token);
  assert.equal(shown.status, 200);
  assert.equal(shown.body.reports[0].title, 'An imported title snapshot');
  assert.equal(shown.body.reports[0].employer_id, employer.id);
  assert.equal(shown.body.reports[0].job_status, 'pending');
  assert.equal('reporter_id' in shown.body.reports[0], false);
  assert.equal((await call(resolve, admin.token, { resolution: 'removed' })).status, 400);

  registerRpc('resolve_job_report', () => 'resolved');
  assert.deepEqual(await call(resolve, admin.token, { resolution: 'removed', note: '  Scam confirmed  ' }),
    { status: 200, body: { ok: true } });
  assert.deepEqual(rpcCalls[0]?.args, {
    target_report: report.id, action: 'removed', acting_admin: admin.id, admin_note: 'Scam confirmed',
  });
});

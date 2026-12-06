// Mounted inside admin.ts, after authentication and the admin-only role check.
import express from 'express';
import { supabase } from './db.js';
import { brokenText, letters, manyLines } from './listing-rules.js';
import { forgetOpenJobs } from './jobs.js';

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.get('/', async (req, res) => {
  const status = req.query.status ?? 'open';
  if (status !== 'open' && status !== 'resolved' && status !== 'all') {
    return res.status(400).json({ error: 'Unknown report status' });
  }
  let query = supabase.from('job_reports')
    .select('id, job_id, job_title, organization, reason, details, created_at, resolved_at, resolution')
    .order('created_at', { ascending: status === 'open' })
    .order('id')
    .limit(100);
  if (status === 'open') query = query.is('resolved_at', null);
  if (status === 'resolved') query = query.not('resolved_at', 'is', null);
  const { data: reports, error } = await query;
  if (error) {
    console.error('reading listing reports failed:', error);
    return res.status(500).json({ error: 'Could not load the reports.' });
  }

  // Use the saved title and company if the job was deleted after someone reported it.
  const ids = [...new Set(reports.map((report) => report.job_id).filter(Boolean))];
  const { data: jobs, error: jobsError } = ids.length
    ? await supabase.from('jobs').select('id, status, posted_by, source').in('id', ids)
    : { data: [], error: null };
  if (jobsError) {
    console.error('reading reported jobs failed:', jobsError);
    return res.status(500).json({ error: 'Could not load the reports.' });
  }
  const byId = new Map(jobs.map((job) => [job.id, job]));
  return res.json({
    reports: reports.map(({ job_title, organization, ...report }) => {
      const job = byId.get(report.job_id);
      return {
        ...report,
        title: job_title,
        company_name: organization,
        job_status: job?.status ?? null,
        employer_id: job?.source === 'employer' ? job.posted_by : null,
      };
    }),
  });
});

router.post('/:id/resolve', async (req, res) => {
  if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Report not found' });
  const { resolution, note } = req.body ?? {};
  if (resolution !== 'no-problem' && resolution !== 'removed' && resolution !== 'suspend') {
    return res.status(400).json({ error: 'Choose what to do with the report.', field: 'resolution' });
  }
  if (note != null && (typeof note !== 'string' || brokenText(note) || letters(manyLines(note)) > 500)) {
    return res.status(400).json({ error: 'Keep notes to 500 characters or fewer.', field: 'note' });
  }
  const cleaned = note == null ? null : manyLines(note) || null;
  if (resolution !== 'no-problem' && !cleaned) {
    return res.status(400).json({ error: 'Give a reason for this action.', field: 'note' });
  }

  const { data, error } = await supabase.rpc('resolve_job_report', {
    target_report: req.params.id, action: resolution, acting_admin: req.user!.id, admin_note: cleaned,
  });
  if (error) {
    if (error.code === '23514' || error.code === '40001') {
      return res.status(409).json({ error: 'The listing changed while you reviewed it. Reload the queue and try again.' });
    }
    console.error('resolving report failed:', error);
    return res.status(500).json({ error: 'Could not resolve the report.' });
  }
  if (data === 'missing') return res.status(404).json({ error: 'Report not found' });
  if (data === 'self') return res.status(403).json({ error: 'You cannot review your own listing or company.' });
  if (data !== 'resolved') return res.status(409).json({ error: 'This action is no longer available. Reload the queue and try again.' });
  forgetOpenJobs();
  return res.json({ ok: true });
});

export default router;

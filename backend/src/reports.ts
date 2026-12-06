// A signed-in account can tell ScoutSearch about a listing. The database does
// the duplicate check, daily limit and any automatic hide together.
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken } from './middleware.js';
import { brokenText, letters, manyLines } from './listing-rules.js';
import { forgetOpenJobs } from './jobs.js';

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REASONS = new Set([
  'scam', 'asks-for-money', 'asks-for-personal-info', 'not-for-students',
  'wrong-details', 'offensive', 'other',
]);

router.post('/', authenticateToken, async (req, res) => {
  const { job_id: jobId, reason, details } = req.body ?? {};
  if (typeof jobId !== 'string' || !UUID.test(jobId)) {
    return res.status(404).json({ error: 'Job not found' });
  }
  if (!REASONS.has(reason)) {
    return res.status(400).json({ error: 'Choose a reason for the report.', field: 'reason' });
  }
  if (details != null && (typeof details !== 'string' || brokenText(details) || letters(manyLines(details)) > 1000)) {
    return res.status(400).json({ error: 'Keep details to 1,000 characters or fewer.', field: 'details' });
  }

  const { data, error } = await supabase.rpc('file_job_report', {
    target_job: jobId,
    acting_reporter: req.user!.id,
    report_reason: reason,
    report_details: details == null ? null : manyLines(details) || null,
  });
  if (error) {
    console.error('filing job report failed:', error);
    return res.status(500).json({ error: 'Could not send the report. Try again.' });
  }
  if (!data) return res.status(404).json({ error: 'Job not found' });
  if (data.no_profile) return res.status(403).json({ error: 'Finish setting up your account before reporting a listing.' });
  if (data.limited) return res.status(429).json({ error: 'You can send up to ten reports per day.' });
  if (data.hidden) forgetOpenJobs();

  // The caller sees only their own report ID. Counts and moderation belong to admins.
  return res.status(data.created ? 201 : 200).json({ report: { id: data.id } });
});

export default router;

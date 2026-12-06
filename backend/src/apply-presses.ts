// Store one weekly total per open employer listing. No viewer identity is stored with a press.
import express from 'express';
import type { Request, Response } from 'express';
import { supabase } from './db.js';
import { authenticateToken } from './middleware.js';
import { DAY, HOUR, limit } from './rate-limit.js';

const router = express.Router();
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const bostonDate = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit',
});

export function bostonWeek(now = new Date()): string {
  const parts = Object.fromEntries(bostonDate.formatToParts(now).map(({ type, value }) => [type, value]));
  // Treat Boston's calendar date as UTC just for date arithmetic across daylight saving changes.
  const date = new Date(`${parts.year}-${parts.month}-${parts.day}T00:00:00Z`);
  return new Date(date.valueOf() - ((date.getUTCDay() + 6) % 7) * DAY).toISOString().slice(0, 10);
}

router.post('/', (req, res, next) => {
  if (req.get('Authorization')) return authenticateToken(req, res, next);
  return next();
}, async (req, res) => {
  const id = req.body?.job_id;
  if (typeof id !== 'string' || !UUID.test(id)) return res.status(400).json({ error: 'Choose a valid listing.' });
  const rateKey = req.user ? `account:${req.user.id}` : `guest:${req.ip ?? 'unknown'}`;
  if (!limit(`apply-press:${rateKey}`, 60, HOUR)) return res.status(429).json({ error: 'Too many Apply presses.' });
  const { error } = await supabase.rpc('count_apply_press', { target_job: id, clicking_account: req.user?.id ?? null });
  if (error) {
    console.error('apply press count failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  // The response is the same for counted presses, owner presses, and unavailable listings.
  return res.status(204).end();
});

// Mounted under the authenticated employer router. First select the caller's own listings,
// then read totals for just those IDs. Missing rows and totals below five get the same label.
export async function readApplyPresses(req: Request, res: Response) {
  const week = bostonWeek();
  const { data: jobs, error: jobsError } = await supabase.from('jobs').select('id, title')
    .eq('source', 'employer').eq('posted_by', req.user!.id).order('created_at', { ascending: false });
  if (jobsError) {
    console.error('apply press listings lookup failed:', jobsError);
    return res.status(500).json({ error: 'Database error' });
  }
  if (!jobs.length) return res.json({ week_of: week, job_counts: [] });
  const { data: totals, error } = await supabase.from('job_apply_presses').select('job_id, presses')
    .eq('week', week).in('job_id', jobs.map((job) => job.id));
  if (error) {
    console.error('weekly apply press lookup failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  const counts = new Map(totals.map((row) => [row.job_id, Number(row.presses)]));
  return res.json({
    week_of: week,
    job_counts: jobs.map(({ id, title }) => {
      const count = counts.get(id) ?? 0;
      return { job_id: id, title, count: count >= 5 ? count : 'fewer than 5' };
    }),
  });
}

export default router;

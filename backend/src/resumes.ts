// frontend/plans.md Task B8: each student's resumes from the Resume builder, saved with their account.
//   GET /api/resumes/me   your resumes, or null if you haven't saved any   -> { resume: { data, updated_at } | null }
//   PUT /api/resumes/me   save them (replaces the whole thing)             -> { resume: { data, updated_at } }
//                         (409 { error, resume } if another device saved first, see below)
// "me" because there's only ever your own: nobody can ask for someone else's.
// Every route needs you to be logged in (authenticateToken).
//
// A student can keep up to 5 resumes (one for software jobs, one for restaurant jobs...). They're
// all saved together in the student's one row, as a "resume set": { main, slots: [...] }.
// resume-set.ts explains the shape and does the checking. Rows from before there could be more
// than one hold just one resume ({ contact, education, ... }); both shapes can be saved and read.
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken } from './middleware.js';
import { cleanResume, cleanResumeSet, isResumeSet, TOO_BIG, withMainResume } from './resume-set.js';

const router = express.Router();

// every route in this file: log in first (401 if not)
router.use(authenticateToken);

// The columns every answer has
const columns = 'student_id, data, updated_at';


// GET /api/resumes/me: your saved resumes, or null if there aren't any yet
router.get('/me', async (req, res) => {
  const { data, error } = await supabase
    .from('resumes')
    .select(columns)
    .eq('student_id', req.user!.id)
    .maybeSingle();

  if (error) {
    console.error('resume lookup failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  res.json({ resume: data });
});


// When saving goes wrong. 23514 means the database's own size check said no (resumes.sql: at
// most 100,000 bytes for all of a student's resumes together). That's "too big" (413, like
// express.json's own answer for a body over 100 KB), so the Resume builder can say what to do
function saveFailed(res: express.Response, error: { code?: string }) {
  if (error.code === '23514') return res.status(413).json({ error: TOO_BIG });
  console.error('resume save failed:', error);
  return res.status(500).json({ error: 'Database error' });
}


// PUT /api/resumes/me: save your resumes.
// body { data: { main, slots: [{ id, name, resume }] }, base_updated_at? }
// (or data: { contact, education, ... }, just one resume, from a tab opened before there could be
// more than one. If you have a set already, it goes in as your MAIN resume and the others stay)
//
// base_updated_at stops two devices from quietly overwriting each other. It's the
// updated_at of the copy this browser started from (what GET or the last PUT gave back):
//   a time  "only save if the saved one is still that one"
//   null    "only save if there's none yet" (this browser has never seen one)
//   left out  save no matter what
// If someone saved in between (another device), nothing is saved, and the answer is
// 409 with the copy that's there now, so the Resume builder can ask which one to keep.
// To keep yours anyway, send it again with THAT copy's updated_at.
router.put('/me', async (req, res) => {
  const studentId = req.user!.id;
  const sent = req.body?.data;
  // a set (with "slots"), or one resume on its own
  const checked = isResumeSet(sent) ? cleanResumeSet(sent) : cleanResume(sent);
  if ('problem' in checked) {
    return res.status(400).json({ error: checked.problem });
  }
  // "let": a single resume can change it below
  let base = req.body?.base_updated_at;
  // a time has to look like one ("2026-11-29T15:56:17.942+00:00", what GET and PUT give back).
  // Date.parse alone isn't enough: it takes "1" as a year, and then the database says no (a 500)
  const looksLikeATime = (text: string) => /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(text) && !Number.isNaN(Date.parse(text));
  if (base !== undefined && base !== null && (typeof base !== 'string' || !looksLikeATime(base))) {
    return res.status(400).json({ error: 'base_updated_at has to be a time (or null)' });
  }

  // What gets saved: the set, or the one resume
  let toSave: unknown = 'set' in checked ? checked.set : checked.resume;

  // Just one resume, but what's saved is a set: put it in as the main one, so the
  // others aren't lost. That needs what's saved now, so look it up first
  if ('resume' in checked) {
    const { data: row, error } = await supabase.from('resumes').select(columns).eq('student_id', studentId).maybeSingle();
    if (error) {
      console.error('resume lookup failed:', error);
      return res.status(500).json({ error: 'Database error' });
    }
    if (row && isResumeSet(row.data)) {
      const merged = withMainResume(row.data, checked.resume);
      // the saved set can't take it (see withMainResume): save nothing, and answer like a
      // clash (409 with what's saved), so no resume is thrown away
      if (merged === null) {
        return res.status(409).json({ error: 'Your resumes were changed on another device.', resume: row });
      }
      toSave = merged;
      // "save no matter what" still has to mean "...the set we just read": if another device
      // saved in between, its other resumes would be lost. (A time or null stays as it is:
      // it already only saves over the copy it names)
      if (base === undefined) base = row.updated_at;
    }
  }

  const newRow = { student_id: studentId, data: toSave, updated_at: new Date().toISOString() };

  // left out: save no matter what ("upsert": insert it, or update it if there's one already)
  if (base === undefined) {
    const { data, error } = await supabase.from('resumes').upsert(newRow, { onConflict: 'student_id' }).select(columns).single();
    if (error) return saveFailed(res, error);
    return res.json({ resume: data });
  }

  if (typeof base === 'string') {
    // only update the row if its updated_at is still the one this browser started from.
    // It's one step in the database, so two saves at the same moment can't both win
    const { data, error } = await supabase
      .from('resumes')
      .update({ data: newRow.data, updated_at: newRow.updated_at })
      .eq('student_id', studentId)
      .eq('updated_at', base)
      .select(columns)
      .maybeSingle();
    if (error) return saveFailed(res, error);
    if (data) return res.json({ resume: data });
    // nothing matched: someone saved in between, or there's no row anymore (see below)
  }

  // base null (or the row it was based on is gone): only add one if there's none
  const { data: added, error: insertError } = await supabase.from('resumes').insert(newRow).select(columns).single();
  if (!insertError) return res.json({ resume: added });
  if (insertError.code !== '23505') return saveFailed(res, insertError);

  // 23505: there IS one already, and it isn't the one this browser started from.
  // Send it back (409 = "conflict"), so the student can choose
  const { data: current, error: findError } = await supabase
    .from('resumes')
    .select(columns)
    .eq('student_id', studentId)
    .maybeSingle();
  if (findError || !current) {
    console.error('resume lookup after a clash failed:', findError);
    return res.status(500).json({ error: 'Database error' });
  }
  res.status(409).json({ error: 'Your resumes were changed on another device.', resume: current });
});

export default router;

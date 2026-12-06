// Your account's privacy controls (the Settings page's "Your data" buttons, and what the
// Privacy Policy promises):
//   GET    /api/account/export   everything ScoutSearch has saved for your account  -> JSON
//   DELETE /api/account          delete your account and everything tied to it      -> 204
// Every route needs you to be logged in (authenticateToken), and only ever touches YOUR account.
// (These use the login token in the Authorization header, not cookies, so another website
// can't make your browser call them: that's why there's no CSRF token here.)
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken } from './middleware.js';
// Opportunities keeps a copy of the open jobs for 5 minutes (jobs.ts): deleting an employer's
// account deletes their listings, so that copy has to be forgotten right away
import { forgetOpenJobs } from './jobs.js';

const router = express.Router();

router.use(authenticateToken);

// (employer portal, 2026-12-05) what an employer gets back about their own listings: every field
// they filled in, its status, and the review notes an admin left them. Not reviewed_by (which admin
// reviewed it) or approved_version: those are ours, not theirs
const LISTING_EXPORT_COLUMNS = 'id, title, organization, type, level, location, setting, paid, pay_text, deadline, '
  + 'description, requirements, apply_url, department, responsibilities, skills, employment_type, start_date, end_date, '
  + 'pay_min, pay_max, pay_period, benefits, coop_term, duration_weeks, eligible_majors, eligible_years, min_age, '
  + 'min_experience_years, schedule, apply_instructions, required_documents, source, status, created_at, posted_at, '
  + 'version, submitted_at, edited_at, approved_at, reviewed_at, review_note';


// GET /api/account/export: a copy of your data (the right to access and to take it with you)
router.get('/export', async (req, res) => {
  const id = req.user!.id;
  // all the lookups at once (Promise.all waits for all of them).
  // (The Feed's posts, comments, likes, and follows used to be in here too. The Feed was taken
  // out in 2026-11 and its tables deleted, so there's nothing of it left to download)
  // (employer portal, 2026-12-05, as the Privacy Policy now promises: an employer's company
  // profile and every listing they posted, and the reports anyone filed about a listing. Only the
  // reports YOU filed: never the ones other people filed about your listings, which would say who
  // reported them. For a student, the company and listings just come back empty)
  const [profile, studentProfile, applications, resume, company, listings, reports] = await Promise.all([
    supabase.from('profiles').select('*').eq('id', id).maybeSingle(),
    supabase.from('student_profiles').select('data, onboarded_at, updated_at').eq('student_id', id).maybeSingle(),
    supabase.from('applications')
      .select('id, job_id, example_id, title, organization, deadline, status, notes, link, status_detail, applied_on, created_at, updated_at')
      .eq('student_id', id)
      .order('created_at'),
    supabase.from('resumes').select('data, updated_at').eq('student_id', id).maybeSingle(),
    supabase.from('employer_profiles')
      .select('website, industry, description, company_size, headquarters, contact_name, business_email, contact_phone, attested_at, created_at, updated_at')
      .eq('employer_id', id)
      .maybeSingle(),
    supabase.from('jobs').select(LISTING_EXPORT_COLUMNS).eq('posted_by', id).order('created_at'),
    supabase.from('job_reports')
      .select('id, job_id, job_title, organization, reason, details, created_at, resolved_at, resolution')
      .eq('reporter_id', id)
      .order('created_at'),
  ]);
  const failed = [profile, studentProfile, applications, resume, company, listings, reports].find((result) => result.error);
  if (failed) {
    console.error('account export failed:', failed.error);
    return res.status(500).json({ error: 'Database error' });
  }

  // the company profile: its name and where the account stands (on profiles), with the rest
  // (employer_profiles). null for anyone who has never been an employer
  const account = profile.data as { role?: string; company_name?: string | null; employer_status?: string | null } | null;
  const hasCompany = company.data !== null || account?.role === 'employer';

  // no-store: browsers and anything in between must not keep a copy of this answer
  res.set('Cache-Control', 'no-store');
  res.json({
    exported_at: new Date().toISOString(),
    account: { id: id, email: req.user!.email },
    profile: profile.data,
    // what you filled in on the welcome guide and My info
    student_profile: studentProfile.data,
    applications: applications.data,
    resume: resume.data,
    company: hasCompany
      ? { company_name: account?.company_name ?? null, employer_status: account?.employer_status ?? null, ...company.data }
      : null,
    job_listings: listings.data,
    reports_filed: reports.data,
  });
});


// DELETE /api/account: deletes your login in Supabase Auth. Your profiles, tracker, and resume go
// with it: their tables are set to "on delete cascade" (backend/sql/*.sql). So do an employer's
// company profile and listings (jobs.posted_by and employer_profiles are "on delete cascade" too)
router.delete('/', async (req, res) => {
  const { error } = await supabase.auth.admin.deleteUser(req.user!.id);
  if (error) {
    console.error('account delete failed:', error);
    return res.status(500).json({ error: 'Server error' });
  }
  // an employer's open listings just went with the account: forget Opportunities' 5-minute copy,
  // so they disappear for students on the next request, not up to 5 minutes later
  forgetOpenJobs();
  res.status(204).end();
});

export default router;

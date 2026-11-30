// plans.md Task JB3: the routes anyone can use to read jobs (no login needed).
//   GET /api/jobs        a page of open jobs, with filters and search
//   GET /api/jobs/:id    one job
// and one for logged-in students (Opportunities uses it):
//   GET /api/jobs/for-me every filter, sorting (newest, best fit, deadline, company),
//                        and how well each job fits you (fit.ts)
//   POST /api/jobs/refresh  check the job sites for new listings (at most every 30 minutes)
// and the employer and admin routes (plans.md Task JB5, at the bottom of this file):
//   GET    /api/jobs/mine        (employer)        your own jobs, every status -> { jobs }
//   POST   /api/jobs             (employer)        post a job -> 201 { job }
//   PATCH  /api/jobs/:id         (owner or admin)  change a job -> { job }
//   POST   /api/jobs/:id/close   (owner or admin)  close a job -> { job }
//   DELETE /api/jobs/:id         (admin, or the owner while it's pending)  delete a job -> 204
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken, requireRole } from './middleware.js';
// the title rule employer posts are checked against (the same list as jobs.sql step 5)
import { NOT_FOR_OUR_STUDENTS } from './job-sources/shared.js';
// what a post says about grades and cost, for high schoolers' filters (high-school.ts)
import { factsOf } from './high-school.js';
// "Picked for you" (picks.ts)
import { pickForYou } from './picks.js';
// mainResumeOf: Best fit reads the student's MAIN resume (they can keep up to 5, resume-set.ts)
import { mainResumeOf } from './resume-set.js';
import { asksForExperience, checklistFor, fitFor, fitsMajor, mentions, studentFrom, RELATED_MAJORS, type Student } from './fit.js';
import { refreshSources, runImport } from './import-runner.js';
import { closestMiles, findPlace, nameKey, placesIn, statesIn, STATES, type Place, type Where } from './places.js';
import { buildIndex, jobsMentioning, slowChecksFor, type WordIndex } from './word-index.js';

const router = express.Router();

// the columns we send to the frontend: the contract's Job, plus source and status.
// external_id and last_seen_at are only for the importer, so they stay out.
export const JOB_COLUMNS =
  'id, title, organization, type, level, location, setting, paid, pay_text, deadline, ' +
  'description, requirements, apply_url, posted_by, created_at, posted_at, source, status';

const PAGE_SIZE = 50;

// the values each filter allows: the same lists as the checks in backend/sql/jobs.sql
const TYPES = ['internship', 'co-op', 'research', 'program'];
const LEVELS = ['high-school', 'college', 'both'];
const SETTINGS = ['remote', 'hybrid', 'on-site'];
const PAID = ['true', 'false'];

// what a uuid looks like: 8-4-4-4-12 hex digits
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


// reads one filter from the URL, e.g. the "co-op" in ?type=co-op. Returns:
//   undefined -> the filter wasn't used (missing, or empty like ?type=)
//   a string  -> one of the allowed values
//   null      -> anything else, which the route turns into a 400
function readFilter(value: unknown, allowed: string[]): string | undefined | null {
  if (value === undefined || value === '') return undefined;
  // typeof matters: ?type=a&type=b gives a list, not a string
  if (typeof value !== 'string' || !allowed.includes(value)) return null;
  return value;
}

// today as YYYY-MM-DD, in Boston time (where our students are).
// 'en-CA' just happens to write dates as YYYY-MM-DD. without timeZone it would use whatever
// clock the server runs on, and servers often run on UTC, which turns into "tomorrow"
// at 7pm Boston time and would hide jobs due today too early.
function today(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}


// JB3b: GET /api/jobs?type=&level=&setting=&paid=&q=&page=
router.get('/', async (req, res) => {
  const type = readFilter(req.query.type, TYPES);
  const level = readFilter(req.query.level, LEVELS);
  const setting = readFilter(req.query.setting, SETTINGS);
  const paid = readFilter(req.query.paid, PAID);

  if (type === null || level === null || setting === null || paid === null) {
    return res.status(400).json({ error: 'Unknown filter value' });
  }

  // page=1 is the first 50 jobs, page=2 the next 50, and so on. no page means page 1.
  // at most 4 digits, so nobody can ask the database to skip billions of rows
  const pageText = req.query.page || '1';
  if (typeof pageText !== 'string' || !/^[1-9]\d{0,3}$/.test(pageText)) {
    return res.status(400).json({ error: 'Unknown page' });
  }
  const page = Number(pageText);

  // search words: keep only letters, digits, spaces and hyphens.
  // q goes inside a filter string where commas, dots, brackets, quotes, % and * all have
  // special meanings, so leaving any of them in could break the query or change what it does.
  // (\p{L} = any letter, including accented ones. \p{M} = accent marks typed as their own
  // character, which some languages need too (Hindi's vowel signs). \p{N} = any digit.
  // \s = any kind of space: a tab, or the no-break space in text pasted from a web page,
  // so "software engineer" doesn't get glued into "softwareengineer".)
  // normalize('NFC') first joins a letter with an accent typed separately into one letter,
  // so "José" typed that way still matches the "José" saved in the database.
  // Array.from(...).slice counts letters, not code units: a plain .slice(0, 100) can cut a
  // rare letter in half, and supabase-js can't put half a letter in a web address (it throws)
  const qText = req.query.q ?? '';
  if (typeof qText !== 'string') {
    return res.status(400).json({ error: 'Unknown search' });
  }
  const cleaned = qText.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s-]/gu, '').replace(/\s+/g, ' ').trim();
  const q = Array.from(cleaned).slice(0, 100).join('');

  let query = supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    // pending jobs wait for an admin, closed ones are gone: only open jobs are listed
    .eq('status', 'open')
    // hide past deadlines: keep jobs with no deadline, or one that's today or later
    .or(`deadline.is.null,deadline.gte.${today()}`);

  if (type) query = query.eq('type', type);
  if (setting) query = query.eq('setting', setting);
  // paid=false means "says it's unpaid". jobs that don't say (null) match neither
  if (paid) query = query.eq('paid', paid === 'true');

  if (level) {
    // a job marked 'both' fits high schoolers AND college students, so it shows up for either
    query = level === 'both'
      ? query.eq('level', 'both')
      : query.in('level', [level, 'both']);
  }

  if (q) {
    // the search word anywhere in the title or the company name, ignoring upper/lower case
    query = query.or(`title.ilike.%${q}%,organization.ilike.%${q}%`);
  }

  const from = (page - 1) * PAGE_SIZE;
  const { data: jobs, error } = await query
    // newest first, by when the company posted it (posted_at, jobs.sql step 6). Jobs whose
    // site didn't say go after the ones that did, newest found first. every job saved by the
    // same import has the exact same created_at, so id breaks the last tie. without it, the
    // order among them could change between requests, and the same job could show up on
    // page 1 AND page 2.
    .order('posted_at', { ascending: false, nullsFirst: false })
    .order('created_at', { ascending: false })
    .order('id')
    // range counts from 0 and includes both ends: page 1 = rows 0 to 49
    .range(from, from + PAGE_SIZE - 1);

  if (error) {
    console.error('job list failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }

  // fewer than 50 jobs back means this is the last page
  res.json({ jobs });
});


// ---------- GET /api/jobs/for-me ----------
// Opportunities' list, for a logged-in student. It loads every open job once (kept for a minute,
// see openJobs), then filters, sorts, and scores them here in code. That lets it match whole
// words ("AI" isn't in "maintain"), and sort by how well each job fits you, across ALL the jobs.
//
// ?type= &level= &setting= &paid=true   the same as GET /api/jobs
// &q=            search words, in the title, company, or location
// &include=      words the job must mention, with commas between ("python,spanish")
// &exclude=      words it must NOT mention ("phd,us citizen")
// &posted=       day | week | month (when the company posted it)
// &deadline=     has (it has one) | soon (due in the next 2 weeks)
// &location=     a city or state, like "Worcester", "Boston, MA", or "CA" (places.ts finds it on the map)
// &within=       10 | 25 (the default) | 50 | 100: miles from that city
// &hide=         a company to leave out (repeat it for more: &hide=A&hide=B)
// &major=only    only jobs that fit your major (from your profile)
//       =related your major, or a field next to it (RELATED_MAJORS in fit.ts)
// &sort=         newest (the default) | fit | deadline | company
// &added_since=  a time ("2026-11-22T15:04:05.000Z"): only jobs ScoutSearch saved after it, for
//                "3 new matches since your last visit" on Opportunities (plan item #23)
// &experience=hide  leave out jobs whose post asks for 1 or more years of work experience (an AI
//                read it: ai_years). A post that doesn't say stays. hidden_for_experience says how many
//                were left out
// For high schoolers' filters (what a post says is read by high-school.ts; one that doesn't say stays):
// &cost=free-or-paid  leave out programs that cost money to attend ("Free or paid only")
// &near_me=1     within 25 miles of the city on their profile, or remote ("Near me or online").
//                near_me in the answer is that city, or null if their profile has no city we can
//                find (then only remote jobs are kept, and the page asks for their city)
// &grade=mine    leave out jobs whose post says they're for other grades than theirs (from the class
//                year on their profile). grade in the answer is their grade, or null if we can't tell
//                (then this filter is skipped, and grade_ignored is true)
// &page=         1, 2, 3... (50 jobs a page)
// -> { jobs: [each job, plus fit: { score, reasons } and checklist: "Can I apply?" (checklistFor
//      in fit.ts: [{ kind, text, status, note }])], total, more, major,
//      major_ignored: true if &major= was skipped, because the major on the profile has no words
//            we can look for (then the page suggests picking one from the list),
//      near: where &location= was found ({ city: "Worcester, MA", within: 25 } or { state: "Massachusetts" }),
//            or null (no location, or one we couldn't find: then it matches the words, the old way),
//      suggestions: when fewer than 10 jobs match, ways to see more (see pickJobs) }

// How long the list of open jobs is kept before asking the database again: 5 minutes, so a
// student changing filters doesn't load thousands of jobs every time, and the word index
// (word-index.ts) isn't rebuilt every minute. Refresh forgets it right away (forgetOpenJobs), so
// only a CLI import (npm run import-jobs, another process) waits up to 5 minutes to show.
// (Tests set JOBS_CACHE_SECONDS=0)
const CACHE_MS = Number(process.env.JOBS_CACHE_SECONDS ?? 300) * 1000;
type ListedJob = Record<string, unknown> & {
  id: string; title: string; organization: string; type: string; level: string; setting: string | null;
  paid: boolean | null; location: string | null; deadline: string | null; posted_at: string | null;
  created_at?: string | null;  // when ScoutSearch first saved it
  description: string | null; requirements: string[] | null;
  ai_majors?: string[] | null; ai_skills?: string[] | null; ai_tagged_at?: string | null;
  ai_years?: number | null; ai_years_quote?: string | null; ai_must_skills?: string[] | null;
};
export type OpenJob = { job: ListedJob; text: string; places: Place[]; states: string[] };
// each open job, with all its words in lower case (text), for matching, and the US places in
// its location (places.ts), for "within 25 miles of Worcester", and the states it's in (for a
// state search like "MA"). texts is every job's text in
// the same order, and index says which jobs use each word (word-index.ts), so matching a word
// is one lookup instead of reading every job
export type OpenJobs = { jobs: OpenJob[]; texts: string[]; index: WordIndex };
let openJobsCache: { at: number; open: OpenJobs } | null = null;
// Best fit also reads each job's AI tags (ai-tags.ts): step 8's majors and skills, and step 10's
// years of experience and must-have skills. If a step hasn't been run yet, its columns don't
// exist, so we ask with the ones before it instead of breaking Opportunities (or losing the
// majors and skills just because step 10 is missing)
const AI_COLUMN_SETS = [
  ', ai_majors, ai_skills, ai_tagged_at, ai_years, ai_years_quote, ai_must_skills',   // steps 8 and 10
  ', ai_majors, ai_skills, ai_tagged_at',                                             // step 8 only
  '',                                                                                 // neither
];
let aiColumnSet = 0;

// Goes up by one each time forgetOpenJobs runs (a job changed). A load that started reading
// before that read the OLD jobs, so it must not be kept: without this, it would finish after the
// forget and keep the old list for another 5 minutes
let cacheGeneration = 0;

// The newest load, if one is running or waiting to run. Students who ask while it runs wait for
// that same load instead of starting their own: 20 students opening Opportunities in the same
// second used to mean 20 full copies of every job in memory at once (over 1 GB in the stress test).
// readsGeneration = the cacheGeneration it started reading at, or null if it's still waiting for
// the load before it to finish (then it will read the newest jobs, whatever changes meanwhile)
type Loading = { promise: Promise<OpenJobs | null>; readsGeneration: number | null };
let openJobsLoading: Loading | null = null;

// Every open job, newest posted first, and its word index. null if the database can't be reached
export async function openJobs(): Promise<OpenJobs | null> {
  if (openJobsCache && Date.now() - openJobsCache.at < CACHE_MS) return openJobsCache.open;

  // share the newest load, unless it already started reading before a job changed
  const newest = openJobsLoading;
  if (newest && (newest.readsGeneration === null || newest.readsGeneration === cacheGeneration)) {
    return newest.promise;
  }

  // start a load: right away, or, if an out-of-date one is still running, right AFTER it.
  // never two full loads at the same time, however often jobs change (an employer saving the
  // same job over and over can't make the server load every job 20 times at once).
  // at most one runs and one waits: a second change while one waits is shared (see above)
  const loading: Loading = { promise: Promise.resolve(null), readsGeneration: null };
  const begin = () => {
    loading.readsGeneration = cacheGeneration;
    return loadOpenJobs();
  };
  loading.promise = (newest ? newest.promise.catch(() => null).then(begin) : begin())
    // .finally runs when the load ends either way, so the next miss starts a fresh one
    // (only if it's still the newest: a later change may have queued another after it)
    .finally(() => { if (openJobsLoading === loading) openJobsLoading = null; });
  openJobsLoading = loading;
  return loading.promise;
}

// Loads every open job (Supabase sends at most 1000 rows a call, so it asks 1000 at a time)
async function loadOpenJobs(): Promise<OpenJobs | null> {
  const generation = cacheGeneration;
  const jobs: OpenJob[] = [];
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from('jobs')
      .select(JOB_COLUMNS + AI_COLUMN_SETS[aiColumnSet])
      .eq('status', 'open')
      .or(`deadline.is.null,deadline.gte.${today()}`)
      .order('posted_at', { ascending: false, nullsFirst: false })
      .order('created_at', { ascending: false })
      .order('id')
      .range(from, from + 999);
    // 42703 = "that column doesn't exist". If it's one of the AI columns, ask again from the
    // start with fewer of them (any other missing column is a real problem, reported below)
    if (error && error.code === '42703' && /ai_/.test(error.message) && aiColumnSet < AI_COLUMN_SETS.length - 1) {
      console.error(aiColumnSet === 0
        ? 'jobs.sql step 10 (AI years and must-have skills) hasn\'t been run yet, so Best fit works without them'
        : 'jobs.sql step 8 (AI tags) hasn\'t been run yet, so Best fit works without AI tags');
      aiColumnSet++;
      return loadOpenJobs();
    }
    if (error) {
      console.error('open jobs lookup failed:', error);
      return null;
    }
    for (const job of data as unknown as ListedJob[]) {
      const words = [job.title, job.organization, job.description ?? '', ...(job.requirements ?? [])].join(' ');
      jobs.push({ job, text: words.toLowerCase(), places: placesIn(job.location), states: statesIn(job.location) });
    }
    if (data.length < 1000) break;
  }
  const open = indexJobs(jobs);
  // only keep it if no job changed while it was loading (see cacheGeneration)
  if (generation === cacheGeneration) openJobsCache = { at: Date.now(), open };
  return open;
}

// The jobs, with their texts and word index (word-index.ts). Building the index reads every job
// once (about 80 ms for the 6,700 jobs of 2026-11-17, most without a description; longer
// descriptions make it slower), so it's kept with the jobs (CACHE_MS)
export function indexJobs(jobs: OpenJob[]): OpenJobs {
  const texts = jobs.map((j) => j.text);
  return { jobs, texts, index: buildIndex(texts) };
}

// Forget the kept list, so the next request sees new jobs right away (after a Refresh import, or
// an employer or admin changing an open job). A load that's running right now started before
// the change, so it won't be kept, and the next request queues a fresh one after it (openJobs)
export function forgetOpenJobs() {
  openJobsCache = null;
  cacheGeneration++;
}

// A list of words from ?include= or ?exclude=: split at commas, only letters, digits, spaces,
// and + # . - (so "C++" and "C#" work), at most 8 words of 40 letters. null if it isn't text
function readWords(value: unknown): string[] | null {
  if (value === undefined || value === '') return [];
  if (typeof value !== 'string') return null;
  return [...new Set(value.split(',')
    .map((w) => w.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}\s+#.-]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase())
    .filter((w) => w !== '')
    .map((w) => Array.from(w).slice(0, 40).join('')))].slice(0, 8);
}

// A company list from ?hide= (one, or several). null if it isn't text
function readCompanies(value: unknown): string[] | null {
  if (value === undefined || value === '') return [];
  const list = Array.isArray(value) ? value : [value];
  if (!list.every((v) => typeof v === 'string')) return null;
  return [...new Set((list as string[]).map((v) => v.trim().toLowerCase()).filter((v) => v !== '' && v.length <= 200))].slice(0, 50);
}

// Cleans a search or location box the same way GET /api/jobs cleans its search (see there)
function cleanBox(value: string, allowed: RegExp, most: number): string {
  return Array.from(value.normalize('NFC').replace(allowed, '').replace(/\s+/g, ' ').trim().toLowerCase()).slice(0, most).join('');
}

router.get('/for-me', authenticateToken, async (req, res) => {
  const type = readFilter(req.query.type, TYPES);
  const level = readFilter(req.query.level, LEVELS);
  const setting = readFilter(req.query.setting, SETTINGS);
  const paid = readFilter(req.query.paid, PAID);
  const posted = readFilter(req.query.posted, ['day', 'week', 'month']);
  const deadline = readFilter(req.query.deadline, ['has', 'soon']);
  const sortChoice = readFilter(req.query.sort, ['newest', 'fit', 'deadline', 'company']);
  const major = readFilter(req.query.major, ['only', 'related']);
  const withinChoice = readFilter(req.query.within, ['10', '25', '50', '100']);
  const experience = readFilter(req.query.experience, ['hide']);
  const cost = readFilter(req.query.cost, ['free-or-paid']);
  const nearMeChoice = readFilter(req.query.near_me, ['1']);
  const gradeChoice = readFilter(req.query.grade, ['mine']);
  const include = readWords(req.query.include);
  const exclude = readWords(req.query.exclude);
  const hide = readCompanies(req.query.hide);
  if (type === null || level === null || setting === null || paid === null || posted === null || deadline === null
    || sortChoice === null || major === null || withinChoice === null || experience === null
    || cost === null || nearMeChoice === null || gradeChoice === null
    || include === null || exclude === null || hide === null) {
    return res.status(400).json({ error: 'Unknown filter value' });
  }
  const sort = sortChoice ?? 'newest';
  const pageText = req.query.page || '1';
  if (typeof pageText !== 'string' || !/^[1-9]\d{0,3}$/.test(pageText)) {
    return res.status(400).json({ error: 'Unknown page' });
  }
  const page = Number(pageText);
  const qText = req.query.q ?? '';
  const locationText = req.query.location ?? '';
  if (typeof qText !== 'string' || typeof locationText !== 'string') {
    return res.status(400).json({ error: 'Unknown search' });
  }
  const q = cleanBox(qText, /[^\p{L}\p{M}\p{N}\s-]/gu, 100);
  const location = cleanBox(locationText, /[^\p{L}\p{M}\p{N}\s,.'-]/gu, 60);
  // &added_since=: a time, as text (at most 40 letters). Anything that isn't a time is a 400.
  // It's kept between a year ago and now, so a wrong clock on the student's computer (a time in
  // the future) just means "nothing new yet"
  const sinceText = req.query.added_since;
  let addedSince: number | undefined;
  if (sinceText !== undefined && sinceText !== '') {
    const time = typeof sinceText === 'string' && sinceText.length <= 40 ? Date.parse(sinceText) : NaN;
    if (!Number.isFinite(time)) return res.status(400).json({ error: 'Unknown date' });
    addedSince = Math.min(Math.max(time, Date.now() - 366 * 24 * 60 * 60 * 1000), Date.now());
  }

  // the student (for best fit and "only my major") and the jobs, all at once
  const me = req.user!.id;
  const [profile, resume, all] = await Promise.all([
    supabase.from('student_profiles').select('data').eq('student_id', me).maybeSingle(),
    supabase.from('resumes').select('data').eq('student_id', me).maybeSingle(),
    openJobs(),
  ]);
  if (profile.error || resume.error) {
    console.error('student lookup for fit failed:', profile.error ?? resume.error);
    return res.status(500).json({ error: 'Database error' });
  }
  if (all === null) return res.status(500).json({ error: 'Database error' });
  const student = studentFrom(profile.data?.data, mainResumeOf(resume.data?.data));
  // "For your major" needs words to look for. A typed-in major with none we can use (like
  // "General Studies", or a short form that isn't in MAJOR_SHORT_FORMS in fit.ts) used to get a
  // 400 here, and Opportunities then showed no jobs at all. Now the major filter is skipped
  // instead, and major_ignored tells the page to suggest picking a major from the list
  const majorIgnored = Boolean(major) && student.majorWords.length === 0;

  // &location= on the map (places.ts). A city typed without a state ("Worcester") is their own
  // city if it has that name, or else the one in their home state (from the city on their
  // profile) when that's a real town there, or else the biggest
  const home = findPlace(student.home);
  const homeState = home?.kind === 'city' ? home.place.state : home?.state;
  const near = location ? findPlace(location, homeState ? [homeState] : [], home?.kind === 'city' ? home.place : null) : null;
  const within = Number(withinChoice ?? 25);
  // "Near me or online": the city on their profile, if it's on the map
  const homeCity = home?.kind === 'city' ? home.place : null;
  const nearMe = nearMeChoice ? { home: homeCity, within: NEAR_ME_MILES } : undefined;
  // "My grade": skipped if we can't tell their grade
  const gradeIgnored = Boolean(gradeChoice) && student.grade === null;

  // filter, sort, one page of 50 (each with its fit), and the "see more" suggestions
  const { hiddenForExperience, ...picked } = pickJobs(all, student, {
    type, level, setting, paid, posted, deadline, q, location, near, within, hide, include, exclude,
    major: majorIgnored ? undefined : major, sort, page, addedSince, experience,
    cost, nearMe, grade: gradeChoice && student.grade !== null ? student.grade : undefined,
  });
  // { jobs, total, more, suggestions } from pickJobs, plus your major and where it looked
  res.json({
    ...picked,
    hidden_for_experience: hiddenForExperience,
    near_me: homeCity ? { city: `${homeCity.city}, ${homeCity.state}`, within: NEAR_ME_MILES } : null,
    grade: student.grade,
    grade_ignored: gradeIgnored,
    major: student.major,
    major_ignored: majorIgnored,
    near: near?.kind === 'city' ? { city: `${near.place.city}, ${near.place.state}`, within }
      : near?.kind === 'state' ? { state: STATES[near.state] } : null,
  });
});


// ---------- GET /api/jobs/picked ----------
// "Picked for you" on Opportunities: 3 jobs that fit you best (picks.ts explains how they're chosen)
// &round=   0 (the default), 1, 2...: "Show different ones" asks for the next 3. After the last
//           set it starts over
// &hide=    a company you've hidden (repeat it for more), like /for-me
// -> { jobs: [3 jobs, each with fit and checklist like /for-me's], round, rounds (how many sets of
//      3 there are), level ('high-school' or 'college'), ignored: why there are none ('level':
//      high school or college isn't picked yet; 'profile': no major and fewer than 2 skills) or null }
router.get('/picked', authenticateToken, async (req, res) => {
  const roundText = req.query.round ?? '0';
  if (typeof roundText !== 'string' || !/^\d{1,3}$/.test(roundText)) return res.status(400).json({ error: 'Unknown round' });
  const hide = readCompanies(req.query.hide);
  if (hide === null) return res.status(400).json({ error: 'Unknown filter value' });

  // the student, the jobs on their tracker (never picked again), and the jobs, all at once
  const me = req.user!.id;
  const [profile, resume, tracker, all] = await Promise.all([
    supabase.from('student_profiles').select('data').eq('student_id', me).maybeSingle(),
    supabase.from('resumes').select('data').eq('student_id', me).maybeSingle(),
    supabase.from('applications').select('job_id').eq('student_id', me),
    openJobs(),
  ]);
  if (profile.error || resume.error || tracker.error) {
    console.error('student lookup for picks failed:', profile.error ?? resume.error ?? tracker.error);
    return res.status(500).json({ error: 'Database error' });
  }
  if (all === null) return res.status(500).json({ error: 'Database error' });
  const student = studentFrom(profile.data?.data, mainResumeOf(resume.data?.data));
  const tracked = new Set((tracker.data ?? []).map((row) => row.job_id).filter((id): id is string => typeof id === 'string'));
  const picked = pickForYou(all, student, { round: Number(roundText), hide, tracked });
  res.json({ ...picked, level: student.level });
});

// The filters pickJobs uses: the ones read from the address above, plus where &location= is
// on the map (near: null if it isn't on it, or wasn't given) and how many miles around it
// sort and page too, since pickJobs also sorts and picks the page (see there)
export type Picks = {
  type?: string; level?: string; setting?: string; paid?: string; posted?: string; deadline?: string;
  q: string; location: string; near: Where | null; within: number;
  hide: string[]; include: string[]; exclude: string[]; major?: string;
  sort?: string; page?: number;
  addedSince?: number;   // only jobs ScoutSearch saved after this time (in milliseconds), see &added_since=
  experience?: string;   // 'hide': leave out jobs whose post asks for years of experience (&experience=)
  cost?: string;         // 'free-or-paid': leave out programs that cost money to attend (&cost=)
  nearMe?: { home: Place | null; within: number };   // near their city or remote (&near_me=1)
  grade?: number;        // leave out jobs whose post says they're for other grades (&grade=mine)
};
// "Near me or online": how far from their city counts as near (most high schoolers can't drive far)
const NEAR_ME_MILES = 25;

// "See more" suggestions, for when only a few jobs match (fewer than FEW):
//   { kind: 'wider', within: 50, count }   this many more within 50 miles
//   { kind: 'remote', count }              this many remote jobs (they'd replace the city)
//   { kind: 'related', majors, count }     this many more from the fields next to your major
// The page turns each into a button. Like Handshake's and Indeed's "expand your search": a
// short list in a small city shouldn't be a dead end
export type Suggestion =
  | { kind: 'wider'; within: number; count: number }
  | { kind: 'remote'; count: number }
  | { kind: 'related'; majors: string[]; count: number };
const FEW = 10;
// the next distance up, for 'wider'
const WIDER: Record<number, number> = { 10: 25, 25: 50, 50: 100 };

// The jobs that pass every filter, sorted, one page of them (each with its fit), and the
// suggestions above: { jobs, total, more, suggestions }.
// It's its own function (not inside the route) so it can be tried on the real jobs without a login.
// Fast checks come first, and a job's Best fit is only worked out when it's needed: for every
// matching job when sorting by best fit, otherwise only for the 50 on the page.
// Words are matched with the word index (word-index.ts); useIndex: false reads every job instead,
// which is slower but gives the same answers (pick-jobs.test.ts checks that it does), except the
// two cases word-index.ts explains: words with no letters, and a request that reads too much
export function pickJobs(open: OpenJobs, student: Student, f: Picks, useIndex = true) {
  const day = 24 * 60 * 60 * 1000;
  const postedDays: Record<string, number> = { day: 1, week: 7, month: 31 };
  const postedSince = f.posted ? Date.now() - (postedDays[f.posted] ?? 0) * day : 0;
  // "due soon" = by 2 weeks from today (Boston time, like the rest of this file)
  const soon = new Date(Date.parse(today() + 'T12:00:00Z') + 14 * day).toISOString().slice(0, 10);
  // (Object.hasOwn: the major is free text from the profile, see fitsMajor in fit.ts)
  const related = f.major && Object.hasOwn(RELATED_MAJORS, student.major) ? RELATED_MAJORS[student.major]! : [];
  const wider = f.near?.kind === 'city' ? WIDER[f.within] : undefined;
  let widerCount = 0;
  let remoteCount = 0;
  let relatedCount = 0;
  let hiddenForExperience = 0;

  // Which jobs mention a word, from the index: worked out the first time a word comes up in this
  // request, then kept (each word is checked against every job, so this saves thousands of lookups).
  // Kept under the word as it's written ("Excel"): jobsMentioning ignores upper/lower case itself.
  // slow is this request's allowance for words the index can't answer by itself (word-index.ts),
  // so odd made-up skills or filter words can't make one page load read every job over and over.
  // The filters (include, exclude) are checked first, below, so they always get their share
  const slow = slowChecksFor(open.texts);
  const marks = new Map<string, Uint8Array>();
  const jobsWith = (word: string) => {
    let found = marks.get(word);
    if (!found) {
      found = jobsMentioning(open.index, open.texts, word, slow);
      marks.set(word, found);
    }
    return found;
  };

  // each job that passes, and how to check its words (has), for working out its fit later
  const kept: { job: ListedJob; text: string; has: (w: string) => boolean }[] = [];
  open.jobs.forEach(({ job, text, places, states }, i) => {
    if (f.type && job.type !== f.type) return;
    // a job for "both" fits high schoolers AND college students
    if (f.level && f.level !== 'both' && job.level !== f.level && job.level !== 'both') return;
    if (f.level === 'both' && job.level !== 'both') return;
    if (f.setting && job.setting !== f.setting) return;
    if (f.paid && job.paid !== (f.paid === 'true')) return;
    if (postedSince && !(job.posted_at && Date.parse(job.posted_at) >= postedSince)) return;
    // new since your last visit: saved by ScoutSearch after that time (whenever the company posted it).
    // created_at is when the job's row was made, and a plain import or Refresh never changes it
    // (import-runner.ts leaves it out of the upsert). A few rare cases still make a new row for a job
    // we had before, so an old posting can count as new once: a company's own board taking over from
    // an aggregator's copy (Adzuna, JSearch), or mergeSimilarJobs (job-sources/shared.ts) keeping a
    // different copy of the same posting. An employer's job approved later keeps the time it was
    // first sent, so it may never count as new. Carrying created_at over in those cases is a bigger
    // change, left for later
    if (f.addedSince !== undefined && !(typeof job.created_at === 'string' && Date.parse(job.created_at) > f.addedSince)) return;
    if (f.deadline === 'has' && !job.deadline) return;
    if (f.deadline === 'soon' && !(job.deadline && job.deadline <= soon)) return;
    // high schoolers' filters, from what the post says (factsOf in high-school.ts; a post that
    // doesn't say stays): "Free or paid only" leaves out programs that cost money to attend,
    // "My grade" leaves out jobs for other grades, and "Near me or online" keeps jobs within
    // NEAR_ME_MILES of their city, or remote (with no city on the map, only remote ones)
    if (f.cost === 'free-or-paid' && (factsOf(job).cost ?? 0) > 0) return;
    if (f.grade !== undefined) {
      const grades = factsOf(job).grades;
      if (grades && !grades.includes(f.grade)) return;
    }
    if (f.nearMe && job.setting !== 'remote' && !(f.nearMe.home && closestMiles(places, f.nearMe.home) <= f.nearMe.within)) return;
    if (f.q) {
      const shown = [job.title, job.organization, job.location ?? ''].join(' ').toLowerCase();
      if (!f.q.split(' ').every((w) => shown.includes(w))) return;
    }
    if (f.hide.includes(job.organization.toLowerCase())) return;
    // does this job mention a word? (mentions() in fit.ts, but with the index)
    const has = useIndex ? (w: string) => jobsWith(w)[i] === 1 : (w: string) => mentions(text, w);
    if (!f.include.every(has)) return;
    if (f.exclude.some(has)) return;

    // where: within f.within miles of the city, in the state, or (a place we couldn't find on the
    // map) the words in the job's location, the old way. miles is how far its closest place is
    let miles = Infinity;
    let inPlace = true;
    if (f.near?.kind === 'city') {
      miles = closestMiles(places, f.near.place);
      // a job whose location is just a city name we can't put on the map ("Worcester", "Greater
      // Boston Area", "Cambridge (Hybrid)") still counts when it names this city, as it did before.
      // (Not one with a comma, like "Worcester, England": that one we read, and it isn't in the US)
      const location = (job.location ?? '').toLowerCase();
      const namesIt = places.length === 0 && !location.includes(',') && mentions(location, nameKey(f.near.place.city));
      inPlace = miles <= f.within || namesIt;
    } else if (f.near?.kind === 'state') {
      // the states it's in (statesIn in places.ts): "Washington, DC" isn't in Washington state
      inPlace = states.includes(f.near.state);
    } else if (f.location) {
      inPlace = (job.location ?? '').toLowerCase().includes(f.location);
    }

    // a job too far away that can't count toward a suggestion either: nothing more to check
    // (most jobs, when there's a city: this skips the major check for them)
    const remoteJob = f.location !== '' && !f.setting && job.setting === 'remote';
    const inWider = !inPlace && wider !== undefined && miles <= wider;
    if (!inPlace && !remoteJob && !inWider) return;

    // your major (the same check Best fit uses), and with &major=related, a field next to it too
    const inRelated = () => related.some((m) => fitsMajor(job, m).fits);
    const inMajor = !f.major || fitsMajor(job, student.major, student.majorWords).fits
      || (f.major === 'related' && inRelated());

    // &experience=hide: a job whose post asks for 1 or more years of work experience (an AI read
    // it, asksForExperience in fit.ts) is left out, and counted, so the page can say how many.
    // It's checked last, so the count is only jobs that every other filter kept
    const tooMuchExperience = f.experience === 'hide' && asksForExperience(job);

    // counted for the suggestions, whether or not it's shown
    if (remoteJob && inMajor && !tooMuchExperience) remoteCount++;
    if (inPlace && inMajor) {
      if (tooMuchExperience) hiddenForExperience++;
      else kept.push({ job, text, has });
    } else if (inMajor && inWider && !tooMuchExperience) {
      widerCount++;
    } else if (inPlace && f.major === 'only' && !tooMuchExperience && inRelated()) {
      relatedCount++;
    }
  });

  const suggestions: Suggestion[] = [];
  if (kept.length < FEW) {
    if (wider && widerCount > 0) suggestions.push({ kind: 'wider', within: wider, count: widerCount });
    if (remoteCount > 0) suggestions.push({ kind: 'remote', count: remoteCount });
    if (relatedCount > 0) suggestions.push({ kind: 'related', majors: related, count: relatedCount });
  }

  // sort. The list is already newest posted first, and .sort() keeps that order for ties.
  // Best fit needs every job's fit; the other sorts don't, so their fits wait for the page
  const scored = f.sort === 'fit'
    ? kept.map((k) => ({ ...k, fit: fitFor(k.job, k.text, student, k.has) })).sort((a, b) => (b.fit.score ?? -1) - (a.fit.score ?? -1))
    : kept;
  if (f.sort === 'deadline') scored.sort((a, b) => (a.job.deadline ?? '9999-12-31').localeCompare(b.job.deadline ?? '9999-12-31'));
  if (f.sort === 'company') scored.sort((a, b) => a.job.organization.localeCompare(b.job.organization) || a.job.title.localeCompare(b.job.title));

  // one page of 50, each with its fit: { score, reasons }, and its "Can I apply?" checklist
  // (checklistFor in fit.ts; only for the 50 on the page, so it costs almost nothing)
  const from = ((f.page ?? 1) - 1) * PAGE_SIZE;
  const jobs = scored.slice(from, from + PAGE_SIZE).map((k) => {
    const fit = 'fit' in k ? (k.fit as ReturnType<typeof fitFor>) : fitFor(k.job, k.text, student, k.has);
    return { ...k.job, fit: { score: fit.score, reasons: fit.reasons }, checklist: checklistFor(k.job, student, k.has) };
  });
  // a real student's words shouldn't come near the limit, so say in the server log when a request
  // hits it (only how many words were skipped, nothing about the student)
  if (slow.skipped > 0) console.error(`for-me: skipped ${slow.skipped} slow word checks (over the limit for one request)`);
  return { jobs, total: kept.length, more: from + PAGE_SIZE < kept.length, suggestions, hiddenForExperience };
}


// ---------- Refresh: check the job sites for new listings ----------
//   POST /api/jobs/refresh   start a check (the company boards, NSF, the GitHub lists, and USAJOBS
//                            if its key is set: refreshSources in import-runner.ts), then AI tags
//                            -> 202 { started: true, refresh } or 200 { started: false, refresh }
//   GET  /api/jobs/refresh   how the last check went -> { refresh }
// refresh = { last_started_at, running, worked, next_at (when the next check can start) }
// Only one check every 30 minutes for the whole site (the job_refreshes table, jobs.sql step 7),
// so pressing Refresh over and over can't make our server hammer the job sites. Logged in only.
const REFRESH_EVERY_MS = 30 * 60 * 1000;
type RefreshRow = { started_at: string; finished_at: string | null; worked: boolean | null };

function refreshInfo(row: RefreshRow | null) {
  const started = row ? Date.parse(row.started_at) : 0;
  const finished = row?.finished_at ? Date.parse(row.finished_at) : 0;
  const recent = started > 0 && Date.now() - started < REFRESH_EVERY_MS;
  return {
    last_started_at: started > 0 ? row!.started_at : null,
    // a check that's been "running" for 30 minutes stopped somewhere (the server restarted)
    running: recent && finished < started,
    worked: row?.worked ?? null,
    next_at: new Date(Math.max(Date.now(), started + REFRESH_EVERY_MS)).toISOString(),
  };
}

async function readRefresh(): Promise<RefreshRow | null | undefined> {
  const { data, error } = await supabase.from('job_refreshes').select('started_at, finished_at, worked').eq('id', 1).maybeSingle();
  if (error) {
    console.error('refresh lookup failed:', error);
    return undefined;
  }
  return data;
}

router.get('/refresh', authenticateToken, async (req, res) => {
  const row = await readRefresh();
  if (row === undefined) return res.status(500).json({ error: 'Database error' });
  const info = refreshInfo(row);
  // still going here, even if it started over 30 minutes ago (refreshRunning, below)
  res.json({ refresh: { ...info, running: info.running || refreshRunning } });
});

// true while this server is running a Refresh import. The 30-minute turn only limits how often one
// STARTS; a slow one (many boards, slow sites) could still be going 30 minutes later, and two at
// once would hold twice the memory. So a new turn isn't taken while one is still running here
let refreshRunning = false;

router.post('/refresh', authenticateToken, async (req, res) => {
  if (refreshRunning) {
    const current = await readRefresh();
    if (current === undefined) return res.status(500).json({ error: 'Database error' });
    return res.json({ started: false, refresh: { ...refreshInfo(current), running: true } });
  }
  const now = new Date();
  // "take the turn": one update that only matches if the last check started over 30 minutes
  // ago. Two people pressing Refresh at the same moment can't both get it
  const { data: claimed, error } = await supabase
    .from('job_refreshes')
    .update({ started_at: now.toISOString(), finished_at: null, worked: null })
    .eq('id', 1)
    .lt('started_at', new Date(now.getTime() - REFRESH_EVERY_MS).toISOString())
    .select('started_at, finished_at, worked');
  if (error) {
    console.error('refresh claim failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  let row: RefreshRow | null | undefined = claimed[0];
  if (!row) {
    row = await readRefresh();
    if (row === undefined) return res.status(500).json({ error: 'Database error' });
    if (row) {
      // checked less than 30 minutes ago (or checking right now): not an error, it says when
      return res.json({ started: false, refresh: refreshInfo(row) });
    }
    // no row at all yet (jobs.sql step 7 didn't add it): add it, and take the turn
    const { error: insertError } = await supabase.from('job_refreshes').insert({ id: 1, started_at: now.toISOString() });
    if (insertError) {
      if (insertError.code === '23505') return res.json({ started: false, refresh: refreshInfo(await readRefresh() ?? null) });
      console.error('refresh insert failed:', insertError);
      return res.status(500).json({ error: 'Database error' });
    }
    row = { started_at: now.toISOString(), finished_at: null, worked: null };
  }

  // start it without waiting (it can take a minute or two), and answer right away
  const finish = async (worked: boolean) => {
    // so the next list has the new jobs, without waiting for the kept copy to run out
    forgetOpenJobs();
    const { error: finishError } = await supabase
      .from('job_refreshes')
      .update({ finished_at: new Date().toISOString(), worked })
      .eq('id', 1)
      .eq('started_at', row!.started_at);
    if (finishError) console.error('refresh finish failed:', finishError);
  };
  refreshRunning = true;
  runImport(refreshSources())
    .then((worked) => finish(worked))
    .catch((err) => {
      console.error('refresh import failed:', err);
      return finish(false);
    })
    .finally(() => {
      refreshRunning = false;
    });
  res.status(202).json({ started: true, refresh: refreshInfo(row) });
});


// ---------- JB5: employers post and manage their own jobs, admins manage any ----------
// Every route here needs a login (authenticateToken) AND the right role (requireRole in
// middleware.ts reads it from the profiles table). Hiding buttons on the website is never the
// protection: these checks are.
//
// The rules (backend/plans.md, "Jobs: outside sources + employer postings"):
//   - an employer's job starts 'open' if an admin has verified them, otherwise 'pending'
//     (hidden from students until verify_employer in roles.sql opens it)
//   - the server decides source, posted_by, organization and status. The request body never
//     can: we copy only the fields below out of it, never req.body itself
//   - employers may only change their OWN jobs. Our Supabase key skips RLS (see db.ts), so the
//     "is it yours?" check has to be in the query itself (.eq('posted_by', ...))

// the longest text each field may have (letters). Longer than anyone types on purpose,
// short enough that nobody can fill the database with one huge listing
const MOST_LETTERS: Record<string, number> = { title: 150, location: 200, pay_text: 100, description: 5000 };
const MOST_REQUIREMENTS = 20;
const REQUIREMENT_LETTERS = 300;
// 500: the same limit as a tracker card's link (applications.sql). Students save a job's
// apply_url onto their tracker, so a longer one could never be saved there
const MOST_URL_LETTERS = 500;
// how many jobs one employer can have showing or waiting (open + pending). Closed ones don't
// count, so closing an old job frees a place. It's a soft limit: two posts sent at the exact
// same moment could both get in, which is fine (it only stops one account posting thousands)
const MOST_ACTIVE_JOBS_PER_EMPLOYER = 100;
// and in total, closed ones too, so nobody can fill the database by posting and closing over and over
const MOST_JOBS_PER_EMPLOYER = 500;

// counts letters, not code units (an emoji is one letter here, but two in .length)
const letters = (text: string) => Array.from(text).length;

// invisible characters ("default ignorable" in Unicode: zero-width spaces, the ones that flip text
// right-to-left, variation selectors, fillers...). They can make "P​hD" slip past the title rule,
// or make a company name look like another one, so they're removed. Except two: the zero-width
// joiner and non-joiner (‌, ‍) hold emoji like 👩‍💻 together and are part of normal
// spelling in some languages (Persian), so they stay. The title rule checks a copy without them
// too (ALL_INVISIBLE), so they can't sneak a grad-school title past it either
const INVISIBLE = /(?![‌‍])\p{Default_Ignorable_Code_Point}/gu;
const ALL_INVISIBLE = /\p{Default_Ignorable_Code_Point}/gu;

// text that's nothing but the two joiners INVISIBLE keeps (and spaces) looks empty on screen,
// so it counts as empty: otherwise a title of only "‍" would get past "a title is required"
const onlyInvisible = (text: string) => text.replace(ALL_INVISIBLE, '').trim() === '';

// one line of text: accents joined onto their letters, invisible characters removed, control
// characters (like a tab or a newline) turned into spaces, runs of spaces made into one, and
// the ends trimmed. Nothing visible left -> ''
const oneLine = (text: string) => {
  const line = text.normalize('NFC').replace(INVISIBLE, '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  return onlyInvisible(line) ? '' : line;
};

// several lines of text (the description): the same, but the line breaks stay.
// \r\n (Windows line breaks) become \n, and other control characters (like the "null"
// character \u0000, which Postgres refuses to store) are removed. Nothing visible left -> ''
const manyLines = (text: string) => {
  const lines = text.normalize('NFC').replace(INVISIBLE, '').replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim();
  return onlyInvisible(lines) ? '' : lines;
};

// text from a request can hold half of an emoji (a "lone surrogate", e.g. "\ud800"), which
// Postgres can't store either. isWellFormed() is false for those
const brokenText = (text: string) => !text.isWellFormed();

// is this a real day written as YYYY-MM-DD? ("2027-02-30" isn't: Date would roll it into March.
// Year 0000 isn't either: JavaScript allows it, but Postgres has no year 0 and would refuse it)
function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

// the fields an employer may fill in. Everything else is the server's to decide
const JOB_FIELDS = ['title', 'type', 'level', 'location', 'pay_text', 'description', 'setting', 'paid', 'deadline', 'requirements', 'apply_url'];

// Reads the job fields out of a request body and checks each one.
// partial = false (POST): title, type and level are required.
// partial = true (PATCH): only the fields that are in the body are checked and changed.
// For the optional fields, null (or "") empties them.
// Gives back { fields } (only the allowed fields, cleaned up) or { problem } (a message for a 400).
// Anything else in the body (status, source, posted_by, organization, id...) is ignored.
function readJobFields(body: unknown, partial: boolean): { fields: Record<string, unknown> } | { problem: string } {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return { problem: 'Send the job as { title, type, level, ... }' };
  }
  const input = body as Record<string, unknown>;
  const fields: Record<string, unknown> = {};
  // Object.hasOwn: only the body's own fields, never something inherited like "constructor"
  const has = (key: string) => Object.hasOwn(input, key) && input[key] !== undefined;

  // first, text the database couldn't store (see brokenText), in any field we'd save
  for (const key of JOB_FIELDS) {
    const value = input[key];
    const texts = Array.isArray(value) ? value : [value];
    if (texts.some((text) => typeof text === 'string' && brokenText(text))) {
      return { problem: `${key} has a character we can't save. Try typing it again` };
    }
  }

  // title: required when posting
  if (has('title') || !partial) {
    const title = typeof input.title === 'string' ? oneLine(input.title) : '';
    if (title === '') return { problem: 'A title is required' };
    if (letters(title) > MOST_LETTERS.title!) return { problem: `The title can be at most ${MOST_LETTERS.title} letters` };
    // the same rule as jobs.sql step 5 (the database refuses these titles too, but this way the
    // employer gets a clear message instead of a "server error")
    if (NOT_FOR_OUR_STUDENTS.test(title.replace(ALL_INVISIBLE, ''))) {
      return { problem: 'ScoutSearch only lists jobs for high school and undergraduate students' };
    }
    fields.title = title;
  }

  // type and level: required when posting, one of the allowed values
  for (const [key, allowed] of [['type', TYPES], ['level', LEVELS]] as const) {
    if (has(key) || !partial) {
      const value = input[key];
      if (typeof value !== 'string' || !allowed.includes(value)) {
        return { problem: `${key} has to be one of: ${allowed.join(', ')}` };
      }
      fields[key] = value;
    }
  }

  // location and pay_text: optional, one line of text
  for (const key of ['location', 'pay_text']) {
    if (!has(key)) continue;
    const value = input[key];
    if (value === null) { fields[key] = null; continue; }
    if (typeof value !== 'string') return { problem: `${key} has to be text` };
    const text = oneLine(value);
    if (letters(text) > MOST_LETTERS[key]!) return { problem: `${key} can be at most ${MOST_LETTERS[key]} letters` };
    fields[key] = text === '' ? null : text;
  }

  // description: optional, can have several lines (so it isn't squashed into one line).
  // the frontend shows it as plain text, never as HTML (plans.md), so tags in it can't run
  if (has('description')) {
    const value = input.description;
    if (value === null) {
      fields.description = null;
    } else {
      if (typeof value !== 'string') return { problem: 'description has to be text' };
      const text = manyLines(value);
      if (letters(text) > MOST_LETTERS.description!) return { problem: `description can be at most ${MOST_LETTERS.description} letters` };
      fields.description = text === '' ? null : text;
    }
  }

  // setting: optional, remote / hybrid / on-site. "" (a form's empty choice) empties it too
  if (has('setting')) {
    const value = input.setting === '' ? null : input.setting;
    if (value !== null && (typeof value !== 'string' || !SETTINGS.includes(value))) {
      return { problem: `setting has to be one of: ${SETTINGS.join(', ')}` };
    }
    fields.setting = value;
  }

  // paid: optional, true or false. "" empties it, like setting
  if (has('paid')) {
    const value = input.paid === '' ? null : input.paid;
    if (value !== null && typeof value !== 'boolean') return { problem: 'paid has to be true or false' };
    fields.paid = value;
  }

  // deadline: optional, a real date. When posting, not one that's already passed.
  // (not checked when changing a job: an edit form sends every field back, and a job whose
  // deadline passed should still be editable. A past deadline just hides it from the lists)
  // (YYYY-MM-DD strings sort like dates, so < works)
  if (has('deadline')) {
    const value = input.deadline;
    if (value === null || value === '') {
      fields.deadline = null;
    } else {
      if (typeof value !== 'string' || !isRealDate(value)) return { problem: 'deadline has to be a date like 2027-03-01' };
      if (!partial && value < today()) return { problem: 'The deadline has already passed' };
      fields.deadline = value;
    }
  }

  // requirements: optional list of short texts. blanks are dropped
  if (has('requirements')) {
    const value = input.requirements;
    if (value === null) {
      fields.requirements = [];
    } else {
      if (!Array.isArray(value) || !value.every((item) => typeof item === 'string')) {
        return { problem: 'requirements has to be a list of text' };
      }
      const list = (value as string[]).map(oneLine).filter((item) => item !== '');
      if (list.length > MOST_REQUIREMENTS) return { problem: `You can list at most ${MOST_REQUIREMENTS} requirements` };
      if (list.some((item) => letters(item) > REQUIREMENT_LETTERS)) {
        return { problem: `A requirement can be at most ${REQUIREMENT_LETTERS} letters` };
      }
      fields.requirements = list;
    }
  }

  // apply_url: optional, and only a normal web link. the frontend opens it in a new tab, and a
  // "javascript:..." link would run code on our site instead (jobs.sql step 3 checks this too)
  if (has('apply_url')) {
    const value = input.apply_url;
    if (value === null || value === '') {
      fields.apply_url = null;
    } else {
      if (typeof value !== 'string') return { problem: 'apply_url has to be a web address' };
      const text = value.trim();
      // no spaces or invisible/control characters inside it (the tracker refuses links with
      // spaces too), then it has to be a real http(s) address
      let url: URL | null = null;
      if (!/[\s\p{C}]/u.test(text)) {
        try { url = new URL(text); } catch { /* not a web address at all: handled just below */ }
      }
      if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
        return { problem: 'apply_url has to be a web address starting with https:// or http://' };
      }
      // url.href is the address written the standard way (e.g. a typed "HTTPS://Acme.com"
      // becomes "https://acme.com/"), so that's what we save. Its length is checked after,
      // because writing it the standard way can make it longer
      if (letters(url.href) > MOST_URL_LETTERS) {
        return { problem: `apply_url can be at most ${MOST_URL_LETTERS} letters` };
      }
      fields.apply_url = url.href;
    }
  }

  if (partial && Object.keys(fields).length === 0) {
    return { problem: 'Nothing to change' };
  }
  return { fields };
}

// what the database's own rules say, as a message. 23514 = a check rule in jobs.sql refused it.
// readJobFields checks the same things first, so this only happens if the two ever disagree
function saveFailed(res: express.Response, what: string, error: { code?: string }) {
  console.error(`${what} failed:`, error);
  if (error.code === '23514') return res.status(400).json({ error: 'That job breaks one of our listing rules' });
  return res.status(500).json({ error: 'Database error' });
}


// JB5a: GET /api/jobs/mine (employer). Above GET /:id on purpose: otherwise Express would
// treat "mine" as a job id and send it to that route.
// every status (pending, open, closed), so employers can see what's still waiting for an admin
router.get('/mine', authenticateToken, requireRole('employer'), async (req, res) => {
  const { data: jobs, error } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('source', 'employer')
    .eq('posted_by', req.user!.id)
    .order('created_at', { ascending: false })
    .order('id')
    // MOST_JOBS_PER_EMPLOYER caps how many there can be, so one page holds them all
    // (the cap is soft, see above, so a few extra past it would be the oldest ones)
    .limit(MOST_JOBS_PER_EMPLOYER);

  if (error) {
    console.error('my jobs lookup failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  res.json({ jobs });
});


// JB5b: POST /api/jobs (employer)
router.post('/', authenticateToken, requireRole('employer'), async (req, res) => {
  const read = readJobFields(req.body, false);
  if ('problem' in read) {
    return res.status(400).json({ error: read.problem });
  }
  const me = req.user!.id;

  // the company name comes from the employer's profile (JB4 saved it), never from the body,
  // so nobody can post as a company they didn't sign up with. and how many jobs they have
  // already (open + pending, and in total), for the caps. (head: true = only the count, not the rows)
  const mine = () => supabase.from('jobs').select('id', { count: 'exact', head: true }).eq('source', 'employer').eq('posted_by', me);
  const [profile, active, total] = await Promise.all([
    supabase.from('profiles').select('company_name').eq('id', me).maybeSingle(),
    mine().neq('status', 'closed'),
    mine(),
  ]);
  const lookupError = profile.error ?? active.error ?? total.error;
  if (lookupError) {
    console.error('employer lookup before posting failed:', lookupError);
    return res.status(500).json({ error: 'Database error' });
  }
  const organization = profile.data?.company_name;
  if (typeof organization !== 'string' || organization.trim() === '') {
    // an employer made by hand in the SQL Editor might not have one
    return res.status(409).json({ error: 'Your account needs a company name before you can post' });
  }
  if ((active.count ?? 0) >= MOST_ACTIVE_JOBS_PER_EMPLOYER) {
    return res.status(409).json({ error: `You can have at most ${MOST_ACTIVE_JOBS_PER_EMPLOYER} open or waiting jobs. Close an old one first` });
  }
  if ((total.count ?? 0) >= MOST_JOBS_PER_EMPLOYER) {
    return res.status(409).json({ error: `You've reached the most jobs one account can post (${MOST_JOBS_PER_EMPLOYER}). Ask an admin for help` });
  }

  // ...read.fields first, then the fields only the server decides, so these always win
  const { data: job, error } = await supabase
    .from('jobs')
    .insert({
      ...read.fields,
      organization,
      source: 'employer',
      posted_by: me,
      external_id: null,
      // a verified employer's job shows right away. otherwise it waits for an admin
      status: req.employerVerified ? 'open' : 'pending',
    })
    .select(JOB_COLUMNS)
    .single();

  if (error) return saveFailed(res, 'job insert', error);

  // so Opportunities shows the new job right away (instead of after the 5-minute copy runs out).
  // only for an open job: a pending one isn't in that list, so there's nothing to forget
  if ((job as unknown as JobRow).status === 'open') forgetOpenJobs();
  res.status(201).json({ job });
});


// a job row from JOB_COLUMNS. supabase-js can't work out the type itself because JOB_COLUMNS
// is built from two strings joined together, so we tell TypeScript the part we use
type JobRow = Record<string, unknown> & { status: 'pending' | 'open' | 'closed' };

// the :id in the address if it's shaped like a job id (a uuid), otherwise null.
// checking the shape first matters: something like "abc" would make Postgres throw
// "invalid input syntax for type uuid", which we'd turn into a 500 instead of a 404.
// (typeof: with middleware in front of a route, TypeScript only knows a param as "text or a list")
function jobIdFrom(req: express.Request): string | null {
  const id = req.params.id;
  return typeof id === 'string' && UUID.test(id) ? id : null;
}

// the part of each change that's the same for PATCH and close: only employer-posted jobs, and
// an employer only their own (an admin may change any employer's job).
// onlyOpen: true changes the job only if it's open right now (see close below).
// gives back the updated job, null if there was no such job (or it isn't theirs, or it wasn't
// open), or 'error' (already answered)
async function updateEmployerJob(req: express.Request, res: express.Response, id: string, changes: Record<string, unknown>,
  what: string, options: { onlyOpen?: boolean } = {}) {
  let query = supabase
    .from('jobs')
    .update(changes)
    .eq('id', id)
    // imported jobs belong to their outside site: the importer would undo any change anyway
    .eq('source', 'employer');
  if (req.role !== 'admin') query = query.eq('posted_by', req.user!.id);
  if (options.onlyOpen) query = query.eq('status', 'open');

  const { data: job, error } = await query.select(JOB_COLUMNS).maybeSingle();
  if (error) {
    saveFailed(res, what, error);
    return 'error';
  }
  return job as unknown as JobRow | null;
}

// an employer job this person may manage (the same "yours, or you're an admin" rule as above),
// for working out why a close or delete didn't change anything.
// gives back the job, null if there's no such job (or it isn't theirs), or 'error' (already answered)
async function findEmployerJob(req: express.Request, res: express.Response, id: string) {
  let query = supabase.from('jobs').select(JOB_COLUMNS).eq('id', id).eq('source', 'employer');
  if (req.role !== 'admin') query = query.eq('posted_by', req.user!.id);
  const { data, error } = await query.maybeSingle();
  if (error) {
    console.error('job lookup failed:', error);
    res.status(500).json({ error: 'Database error' });
    return 'error';
  }
  return data as unknown as JobRow | null;
}


// JB5c: PATCH /api/jobs/:id (the employer who posted it, or an admin)
// changes only the fields that are in the body. status can't be changed here: closing has its
// own route, and opening a pending job is the admin's verify_employer
router.patch('/:id', authenticateToken, requireRole('employer', 'admin'), async (req, res) => {
  // someone else's job and a job that doesn't exist both get the same 404, so this route
  // can't be used to find out which ids exist (pending jobs are meant to be hidden)
  const id = jobIdFrom(req);
  if (!id) return res.status(404).json({ error: 'Job not found' });

  const read = readJobFields(req.body, true);
  if ('problem' in read) {
    return res.status(400).json({ error: read.problem });
  }

  const job = await updateEmployerJob(req, res, id, read.fields, 'job update');
  if (job === 'error') return;
  if (!job) return res.status(404).json({ error: 'Job not found' });

  // only an open job is in Opportunities' kept list (PATCH never changes the status)
  if (job.status === 'open') forgetOpenJobs();
  res.json({ job });
});


// JB5c: POST /api/jobs/:id/close (the employer who posted it, or an admin)
// a closed job leaves the lists but its link still works (GET /:id says it's closed).
// closing twice is fine: the job just stays closed.
// a PENDING job can't be closed. Closed jobs can be opened by anyone with the link, so closing
// a job no admin has checked would publish it without a review (an unverified "employer"
// could post a scam, close it, and share the link). A pending job is deleted instead (below)
router.post('/:id/close', authenticateToken, requireRole('employer', 'admin'), async (req, res) => {
  const id = jobIdFrom(req);
  if (!id) return res.status(404).json({ error: 'Job not found' });

  // only an OPEN job changes (in the same query, so nothing can change in between)
  const job = await updateEmployerJob(req, res, id, { status: 'closed' }, 'job close', { onlyOpen: true });
  if (job === 'error') return;
  if (!job) {
    // nothing changed: there's no such job (for this person), it's pending, or it's closed already
    const found = await findEmployerJob(req, res, id);
    if (found === 'error') return;
    if (!found) return res.status(404).json({ error: 'Job not found' });
    if (found.status === 'pending') {
      return res.status(409).json({ error: 'This job is still waiting for an admin, so nobody can see it yet. Delete it instead' });
    }
    // open: it was pending a moment ago, and an admin opened it in between our two questions
    // to the database. Rare, and pressing Close again works, so say so instead of guessing
    if (found.status === 'open') {
      return res.status(409).json({ error: 'This job just changed. Try closing it again' });
    }
    // closed already: nothing to do (and Opportunities' list didn't change)
    return res.json({ job: found });
  }

  forgetOpenJobs();
  res.json({ job });
});


// JB5d: DELETE /api/jobs/:id -> 204
// an admin: any job, for removing a listing for good (a scam, a duplicate).
//   careful: an imported job comes back the next time the importer runs, if its site still
//   lists it. students' tracker cards for a deleted job stay, just without the link
//   (applications.job_id is "on delete set null" in applications.sql)
// an employer: only their own job, and only while it's still pending (nobody has seen it, so
//   nothing is lost; this is how they take back a post). A job students may have seen or saved
//   is closed instead, so its link keeps working
router.delete('/:id', authenticateToken, requireRole('employer', 'admin'), async (req, res) => {
  const id = jobIdFrom(req);
  if (!id) return res.status(404).json({ error: 'Job not found' });

  // .select gives back what was deleted, so we can tell "deleted" from "wasn't there"
  let query = supabase.from('jobs').delete().eq('id', id);
  if (req.role !== 'admin') {
    query = query.eq('source', 'employer').eq('posted_by', req.user!.id).eq('status', 'pending');
  }
  const { data: deleted, error } = await query.select('id, status');

  if (error) {
    console.error('job delete failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }
  if (deleted.length === 0) {
    if (req.role !== 'admin') {
      // their own job, but not pending anymore: say what to do instead
      const found = await findEmployerJob(req, res, id);
      if (found === 'error') return;
      if (found) {
        return res.status(409).json({ error: 'Students may have seen this job, so it can only be closed, not deleted' });
      }
    }
    return res.status(404).json({ error: 'Job not found' });
  }

  // only an open job was in Opportunities' kept list
  if (deleted[0]!.status === 'open') forgetOpenJobs();
  res.status(204).end();
});


// JB3c: GET /api/jobs/:id
router.get('/:id', async (req, res) => {
  const { id } = req.params;

  // check the shape first. something like "abc" would make Postgres throw
  // "invalid input syntax for type uuid", which we'd turn into a 500,
  // even though it really just means there's no such job.
  if (!UUID.test(id)) {
    return res.status(404).json({ error: 'Job not found' });
  }

  const { data: job, error } = await supabase
    .from('jobs')
    .select(JOB_COLUMNS)
    .eq('id', id)
    // pending jobs stay hidden until an admin verifies the employer.
    // closed jobs are still shown (the frontend can say "this listing is closed"),
    // so a link a student saved doesn't suddenly turn into "not found".
    .neq('status', 'pending')
    .maybeSingle();

  if (error) {
    console.error('job lookup failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }

  if (!job) {
    return res.status(404).json({ error: 'Job not found' });
  }

  res.json({ job });
});

export default router;

// Tests for "Picked for you" (pickForYou in picks.ts): who gets which jobs, what's never picked,
// 3 from different companies at a time, and "Show different ones".
// Made-up jobs only: no database, no internet, no AI.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studentFrom } from './fit.js';

// jobs.ts makes the Supabase client when it's loaded (db.ts), and that needs an address and a
// key. These fake ones are never used: picking doesn't talk to the database
process.env.SUPABASE_URL ??= 'http://localhost:54321';
process.env.SUPABASE_SECRET_KEY ??= 'not-a-real-key';
const { indexJobs } = await import('./jobs.js');
const { pickForYou } = await import('./picks.js');

// A made-up open job (from its own company, unless one is given)
let nextId = 0;
function job(title: string, more: Record<string, unknown> = {}) {
  nextId++;
  const row = {
    id: `job-${nextId}`, title, organization: `Company ${nextId}`, type: 'internship', level: 'college', setting: 'on-site',
    paid: null, location: 'Boston, MA', deadline: null, posted_at: null, description: '', requirements: [],
    ai_majors: [], ai_skills: [], ai_tagged_at: null, source: 'greenhouse', pay_text: null, ...more,
  } as Record<string, unknown> & { id: string; title: string; organization: string; type: string; level: string; setting: string | null;
    paid: boolean | null; location: string | null; deadline: string | null; posted_at: string | null; description: string | null; requirements: string[] | null };
  return { job: row, text: [row.title, row.organization, row.description ?? ''].join(' ').toLowerCase(), places: [], states: [] };
}
const titles = (r: { jobs: { title: string }[] }) => r.jobs.map((j) => j.title).sort();
const options = (more: Partial<{ round: number; hide: string[]; tracked: Set<string> }> = {}) => ({ round: 0, hide: [], tracked: new Set<string>(), ...more });
const teen = studentFrom({ level: 'high-school', classYear: '10th grade' }, null);

test('a high schooler gets jobs for high schoolers (or both), of any kind, 3 different kinds at once', () => {
  const list = [
    job('Summer Science Program', { level: 'high-school', type: 'program' }),
    job('Museum Internship', { level: 'high-school', type: 'internship' }),
    job('Lab Research Assistant', { level: 'both', type: 'research' }),
    job('Software Engineer Intern', { level: 'college' }),
  ];
  const picked = pickForYou(indexJobs(list), teen, options());
  assert.deepEqual(titles(picked), ['Lab Research Assistant', 'Museum Internship', 'Summer Science Program']);
  assert.deepEqual([picked.round, picked.rounds, picked.ignored], [0, 1, null]);
});

test('a high schooler is never picked a job for 18 and up, for other grades, or one that asks for experience', () => {
  const list = [
    job('Adults Only Program', { level: 'high-school', description: 'Applicants must be 18 years of age or older.' }),
    job('Seniors Program', { level: 'high-school', requirements: ['Open to 12th graders'] }),
    job('Two Years Internship', { level: 'high-school', ai_years: 2 }),
    job('Web Find Internship', { level: 'high-school', source: 'web' }),
    job('Tracked Program', { level: 'high-school' }),
    job('Hidden Co Program', { level: 'high-school', organization: 'Hidden Co' }),
    job('Good Program', { level: 'high-school', type: 'program' }),
  ];
  const tracked = new Set([list[4]!.job.id]);
  const picked = pickForYou(indexJobs(list), teen, options({ tracked, hide: ['hidden co'] }));
  assert.deepEqual(titles(picked), ['Good Program']);
});

test('a high schooler who confirmed they\'re 18 or older can be picked a job for 18 and up (not 21 and up)', () => {
  // (2026-11-28) ScoutSearch is 18+: every account has confirmed it (Student.adult in fit.ts)
  const senior = studentFrom({ level: 'high-school', classYear: '12th grade' }, null, true);
  const list = [
    job('Adults Only Program', { level: 'high-school', description: 'Applicants must be 18 years of age or older.' }),
    job('Twenty One Program', { level: 'high-school', description: 'You must be at least 21 years old.' }),
  ];
  assert.deepEqual(titles(pickForYou(indexJobs(list), senior, options())), ['Adults Only Program']);
});

test('3 from different companies at a time; "Show different ones" gives the next 3, then starts over', () => {
  const list = Array.from({ length: 7 }, (_, i) => job(`Program ${i + 1}`, { level: 'high-school', type: ['program', 'internship', 'research'][i % 3] }));
  // two more from the same company as Program 1
  list.push(job('Program 1 again', { level: 'high-school', organization: list[0]!.job.organization }));
  list.push(job('Program 1 once more', { level: 'high-school', organization: list[0]!.job.organization }));
  const open = indexJobs(list);
  const count = pickForYou(open, teen, options()).rounds;
  // 9 jobs, 3 of them from one company: at least 3 sets (a set comes out smaller rather than
  // having two from the same company)
  assert.ok(count >= 3, String(count));
  const rounds = Array.from({ length: count + 1 }, (_, round) => pickForYou(open, teen, options({ round })));
  assert.equal(rounds[0]!.jobs.length, 3);
  // every set is from different companies, and every job shows once before it starts over
  for (const r of rounds.slice(0, count)) assert.equal(new Set(r.jobs.map((j) => j.organization)).size, r.jobs.length);
  const seen = rounds.slice(0, count).flatMap((r) => r.jobs.map((j) => j.title));
  assert.deepEqual([seen.length, new Set(seen).size], [9, 9]);
  // after the last set, it starts over
  assert.deepEqual(titles(rounds[count]!), titles(rounds[0]!));
});

test('a college student\'s picks are in their major by the title or a degree line, never the AI\'s reading alone', () => {
  const finance = studentFrom({ level: 'college', major: 'Finance or Accounting' }, null);
  const list = [
    job('Finance Intern'),
    job('Summer Analyst', { ai_majors: ['Finance or Accounting'] }),
    job('Analyst Intern', { requirements: ['Pursuing a degree in Finance or Economics'] }),
    job('Finance Program for Teens', { level: 'high-school' }),
  ];
  assert.deepEqual(titles(pickForYou(indexJobs(list), finance, options())), ['Analyst Intern', 'Finance Intern']);
});

test('a job with must-have skills needs half of them', () => {
  const finance = studentFrom({ level: 'college', major: 'Finance or Accounting', skills: ['Excel'] }, null);
  const list = [
    job('Finance Intern A', { ai_must_skills: ['Excel', 'SQL', 'Python'] }),
    job('Finance Intern B', { ai_must_skills: ['Excel', 'SQL'] }),
  ];
  assert.deepEqual(titles(pickForYou(indexJobs(list), finance, options())), ['Finance Intern B']);
});

test('no picks yet: high school or college not picked, or a college student with no major and under 2 skills', () => {
  const list = [job('Finance Intern')];
  assert.equal(pickForYou(indexJobs(list), studentFrom({ major: 'Finance or Accounting' }, null), options()).ignored, 'level');
  assert.equal(pickForYou(indexJobs(list), studentFrom({ level: 'college', skills: ['Excel'] }, null), options()).ignored, 'profile');
  // a high schooler with nothing on their profile still gets picks
  assert.equal(pickForYou(indexJobs([job('Teen Program', { level: 'high-school' })]), studentFrom({ level: 'high-school' }, null), options()).jobs.length, 1);
});

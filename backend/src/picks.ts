// "Picked for you" on Opportunities: 3 open jobs that fit a student best, and "Show different ones"
// for the next 3 (plan: AI experience and skills tags, step 4). It's worked out here on our own
// server from the job list jobs.ts already keeps, with Best fit (fit.ts): no AI is asked anything
// about the student, and nothing about them is sent anywhere.
//
// Who gets what (the owner's choices, 2026-11-28):
//   a college student   jobs for college students (or for both) that are in their major: the job's
//                       TITLE names it, or a degree line in the post does (never the AI's reading
//                       alone: security review). With no major, ones that name 2 of their skills
//   a high schooler     jobs for high schoolers (or for both), of ANY kind: they're exploring, so a
//                       major they're thinking about only helps a job's score. Never a job for ages
//                       18 and up (unless they've confirmed they're 18 or older, like every account
//                       since ScoutSearch became 18+), or one whose post says it's for other grades
//   everyone            never a job that asks for years of experience (we treat every student as
//                       having none yet), one already on their tracker, a company they've hidden,
//                       or one an AI web search found (anyone can add those: security review).
//                       A job with 2 or more must-have skills needs half of them
// The best POOL_SIZE are kept, in Best fit order (then the soonest deadline, then the newest), and
// dealt out 3 at a time: each 3 from 3 different companies, and for a high schooler 3 different
// kinds where it can (a program, an internship, research), so one look shows the range.
// "Show different ones" asks for the next 3 (round 1, 2, ...), and after the last it starts over.
import { asksForExperience, checklistFor, compareSkill, degreeLineNamesMajor, fitFor, fitsMajor, type Student } from './fit.js';
import { factsOf } from './high-school.js';
import { jobsMentioning, slowChecksFor } from './word-index.js';
// (only the types: picks.ts doesn't load jobs.ts, which jobs.ts's route uses this file from)
import type { OpenJob, OpenJobs } from './jobs.js';

const PICKS_AT_ONCE = 3;
const POOL_SIZE = 30;

// Why there are no picks: 'level' = they haven't said high school or college yet (so we'd be
// guessing who it's for), 'profile' = a college student with no major and fewer than 2 skills
export type PicksIgnored = 'level' | 'profile' | null;

type Candidate = { open: OpenJob; has: (w: string) => boolean; score: number; fit: ReturnType<typeof fitFor> };

// The picks for one round: { jobs (with fit and "Can I apply?", like the list), round, rounds, ignored }
// tracked: the ids of the jobs on their tracker. hide: the companies they've hidden (lower case)
export function pickForYou(open: OpenJobs, student: Student, options: { round: number; hide: string[]; tracked: Set<string> }) {
  const none = (ignored: PicksIgnored) => ({ jobs: [], round: 0, rounds: 0, ignored });
  if (!student.levelPicked) return none('level');
  const highSchool = student.level === 'high-school';
  const hasMajor = student.majorWords.length > 0;
  if (!highSchool && !hasMajor && student.skills.length < 2) return none('profile');

  // does a job mention a word? (the word index, like pickJobs in jobs.ts, with the same allowance
  // for words it can't answer by itself)
  const slow = slowChecksFor(open.texts);
  const marks = new Map<string, Uint8Array>();
  const hasFor = (i: number) => (w: string) => {
    let found = marks.get(w);
    if (!found) {
      found = jobsMentioning(open.index, open.texts, w, slow);
      marks.set(w, found);
    }
    return found[i] === 1;
  };

  const candidates: Candidate[] = [];
  open.jobs.forEach((entry, i) => {
    const { job } = entry;
    // who it's for: their level, or both
    if (job.level !== student.level && job.level !== 'both') return;
    if (job.source === 'web' || asksForExperience(job) || options.tracked.has(job.id)) return;
    if (options.hide.includes(job.organization.toLowerCase())) return;
    const facts = factsOf(job);
    if (highSchool) {
      // a post for 18 and up: only for someone who confirmed they're 18 or older (every account
      // since ScoutSearch became 18+, see Student.adult in fit.ts). Older than 18: never picked
      if (facts.age !== null && facts.age >= 18 && !(facts.age === 18 && student.adult)) return;
      if (student.grade !== null && facts.grades && !facts.grades.includes(student.grade)) return;
    }
    const has = hasFor(i);
    if (!highSchool) {
      if (hasMajor) {
        // in their major: the title names it, or a degree line in the post does
        if (fitsMajor(job, student.major, student.majorWords).word === null && !degreeLineNamesMajor(job, student)) return;
      } else if (student.skills.filter(has).length < 2) {
        return;
      }
    }
    // a job with 2 or more must-have skills: they need at least half of them
    const must = (job.ai_must_skills ?? []).filter((s): s is string => typeof s === 'string');
    if (must.length >= 2 && student.skills.length > 0) {
      const theirs = must.filter((s) => compareSkill(student, s) !== 'lack').length;
      if (theirs * 2 < must.length) return;
    }
    const fit = fitFor(job, entry.text, student, has);
    candidates.push({ open: entry, has, score: fit.score ?? -1, fit });
  });

  // Best fit first, then the soonest deadline (none last), then the newest (the list's own order)
  const pool = candidates
    .map((c, order) => ({ c, order }))
    .sort((a, b) => b.c.score - a.c.score
      || (a.c.open.job.deadline ?? '9999-12-31').localeCompare(b.c.open.job.deadline ?? '9999-12-31')
      || a.order - b.order)
    .slice(0, POOL_SIZE)
    .map(({ c }) => c);

  const sets = dealOut(pool, highSchool);
  if (sets.length === 0) return { jobs: [], round: 0, rounds: 0, ignored: null };
  const round = options.round % sets.length;
  const jobs = sets[round]!.map((c) => ({
    ...c.open.job,
    fit: { score: c.fit.score, reasons: c.fit.reasons },
    checklist: checklistFor(c.open.job, student, c.has),
  }));
  return { jobs, round, rounds: sets.length, ignored: null as PicksIgnored };
}

// Deals the pool out PICKS_AT_ONCE at a time, best first: each set from different companies, and for
// a high schooler different kinds where it can. (A set can come out smaller near the end of the pool)
function dealOut(pool: Candidate[], highSchool: boolean): Candidate[][] {
  const left = [...pool];
  const sets: Candidate[][] = [];
  while (left.length > 0) {
    const set: Candidate[] = [];
    // first try: a new company (and a new kind, for a high schooler); then any new company
    for (const sameKindOk of highSchool ? [false, true] : [true]) {
      for (let i = 0; i < left.length && set.length < PICKS_AT_ONCE;) {
        const c = left[i]!;
        const sameCompany = set.some((s) => s.open.job.organization === c.open.job.organization);
        const sameKind = !sameKindOk && set.some((s) => s.open.job.type === c.open.job.type);
        if (!sameCompany && !sameKind) {
          set.push(c);
          left.splice(i, 1);
        } else {
          i++;
        }
      }
    }
    // (a set can be smaller when the rest are all from its companies: better 2 good picks than 3
    // from one company. Those wait for the next set)
    if (set.length === 0) break;
    sets.push(set);
  }
  return sets;
}

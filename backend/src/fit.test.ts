// Tests for Best fit (fitFor in fit.ts): the score a job gets for a student, and its reasons.
// College scores stay as they were; a high schooler's intended major only ever adds points; and
// a job's must-have skills (read by an AI from the post) score how many of them the student has.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checklistFor, fitFor, mentions, studentFrom, type FitJob } from './fit.js';

// a made-up job. text is all of its words, in lower case, like jobs.ts makes it
const job = (title: string, more: Partial<FitJob> & { text?: string } = {}) => {
  const { text, ...rest } = more;
  const fields: FitJob = { title, type: 'internship', level: 'college', setting: null, paid: null, location: null, ...rest };
  return { fields, text: (text ?? title).toLowerCase() };
};
const score = (j: ReturnType<typeof job>, student: ReturnType<typeof studentFrom>) => fitFor(j.fields, j.text, student, (w) => mentions(j.text, w));

test('Can I apply shows employer grade boxes and minimum age alongside the imported text rules', () => {
  const student = studentFrom({ level: 'high-school', classYear: '11th grade' }, null);
  const j = job('Summer Research', { level: 'high-school' });
  const checks = checklistFor({
    ...j.fields,
    requirements: ['Students in 12th grade helped design the project'],
    eligible_years: ['grade-11', 'first-year'],
    min_age: 13,
  }, student, () => false);
  assert.deepEqual(checks.filter((item) => item.kind === 'grade').map(({ text, status }) => ({ text, status })),
    [{ text: 'For 11th grade', status: 'have' }]);
  assert.ok(checks.some((item) => item.kind === 'age' && item.text === 'For ages 13 and up' && item.status === 'check'));

  const imported = checklistFor({ ...j.fields, description: 'For 12th graders, ages 18 and over.' }, student, () => false);
  assert.ok(imported.some((item) => item.kind === 'grade' && item.status === 'missing'));
  assert.ok(imported.some((item) => item.kind === 'age' && item.text === 'For ages 18 and up'));
});

test('a college student\'s score is the same as before (pinned)', () => {
  const student = studentFrom({ level: 'college', major: 'Computer Science', skills: ['Python', 'SQL'], lookingFor: { kinds: ['Internship'] } }, null);
  const j = job('Software Engineering Intern', { text: 'Software Engineering Intern Example Co. You will write Python.' });
  // major 30 of 30, skills 10 of 25 (Python), kind 15 of 15, level 10 of 10: 65 of 80
  const fit = score(j, student);
  assert.equal(fit.score, 81);
  assert.match(fit.reasons[0]!, /^Fits your major \(Computer Science\)/);
  // a college student IS marked down for a job outside their major
  const other = job('Marketing Intern', { text: 'Marketing Intern Example Co. You will write Python.' });
  assert.equal(score(other, student).score, Math.round((35 / 80) * 100));
});

test('a high schooler\'s intended major only adds points: other fields aren\'t marked down', () => {
  const withMajor = studentFrom({ level: 'high-school', major: 'Biology', skills: ['Python'] }, null);
  const noMajor = studentFrom({ level: 'high-school', skills: ['Python'] }, null);
  // a program whose title names no field: the same score with or without the major
  const program = job('Summer Program', { level: 'high-school', type: 'program', text: 'Summer Program. Learn Python.' });
  assert.equal(score(program, withMajor).score, score(program, noMajor).score);
  // one in their field scores higher, and says why
  const biology = job('Biology Research Intern', { level: 'high-school', type: 'research', text: 'Biology Research Intern. Learn Python.' });
  assert.ok(score(biology, withMajor).score! > score(biology, noMajor).score!);
  assert.ok(score(biology, withMajor).reasons.includes('Matches the major you\'re thinking about (Biology)'));
});

test('must-have skills: the points are how many of them the student has (a close one counts half)', () => {
  const student = studentFrom({ level: 'college', skills: ['Python', 'Microsoft Excel'] }, null);
  const j = job('Data Intern', { ai_must_skills: ['Python', 'SQL', 'Excel'], text: 'Data Intern. Python, SQL and Excel required.' });
  const fit = score(j, student);
  // Python (have) + Excel (close: "Microsoft Excel") = 1.5 of 3: 13 of 25 skills points, plus 10 of 10 for the level
  assert.equal(fit.score, Math.round(((13 + 10) / 35) * 100));
  assert.ok(fit.reasons.includes('You have 2 of this job\'s 3 must-have skills (Python, Excel), from an AI reading of the post'), fit.reasons.join(' | '));
  // all of them
  const all = job('Data Intern', { ai_must_skills: ['Python', 'Excel'], text: 'Data Intern' });
  assert.ok(score(all, studentFrom({ skills: ['Python', 'Excel'] }, null)).reasons.some((r) => r.startsWith('You have all 2 of this job\'s must-have skills')));
  // none of them: no points, and no reason
  const none = job('Data Intern', { ai_must_skills: ['Rust', 'Go'], text: 'Data Intern' });
  assert.ok(!score(none, student).reasons.some((r) => r.includes('must-have')));
});

test('with fewer than 2 must-haves, skills are scored the old way (one is too easy for a post to fake)', () => {
  const student = studentFrom({ level: 'college', skills: ['Python'] }, null);
  const one = job('Data Intern', { ai_must_skills: ['Python'], text: 'Data Intern. Python.' });
  const plain = job('Data Intern', { text: 'Data Intern. Python.' });
  assert.equal(score(one, student).score, score(plain, student).score);
  assert.ok(score(one, student).reasons.includes('Mentions Python from your skills'));
});

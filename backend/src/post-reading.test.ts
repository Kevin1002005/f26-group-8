// Tests for post-reading.ts: what the AI says about a post's required years of experience and
// must-have skills is only kept when the post's own words back it up.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkMustSkills, checkYears, excerptFor } from './post-reading.js';

// a post with just these requirement lines (and no description)
const post = (...requirements: string[]) => ({ description: null, requirements: requirements });
const years = (p: ReturnType<typeof post>, n: number | null, quote: string | null) => checkYears(p, n, quote).years;

test('years are kept when the post itself says them', () => {
  assert.equal(years(post('2+ years of experience with SQL'), 2, '2+ years of experience with SQL'), 2);
  assert.equal(years(post('At least 3 years of professional experience required.'), 3, '3 years of professional experience'), 3);
  // a range is its first number; written as a word too
  assert.equal(years(post('1-3 years of experience in marketing'), 1, '1-3 years of experience'), 1);
  assert.equal(years(post('1 – 2 yrs of work experience'), 1, '1 - 2 yrs of work experience'), 1);
  assert.equal(years(post('Two years of experience in a lab'), 2, 'Two years of experience'), 2);
  // "no experience needed" is 0 (good news, not "doesn't say")
  assert.equal(years(post('No prior experience required - we will train you!'), 0, 'No prior experience required'), 0);
  // the quote comes back as the post wrote it
  assert.deepEqual(checkYears(post('2+ years of experience with SQL'), 2, ' 2+ years of experience '), { years: 2, quote: '2+ years of experience' });
});

test('years the post doesn\'t really ask for become "doesn\'t say" (null)', () => {
  // only preferred, or school can stand in for it
  assert.equal(years(post('3+ years of experience preferred'), 3, '3+ years of experience'), null);
  assert.equal(years(post('2 years of experience or equivalent coursework'), 2, '2 years of experience'), null);
  // years that aren't work experience
  assert.equal(years(post('Must be 18 years or older'), 18, '18 years or older'), null);
  assert.equal(years(post('Completed 2 years of college coursework'), 2, '2 years of college coursework'), null);
  assert.equal(years(post('Our company has 25 years of experience serving clients'), 25, '25 years of experience'), null);
  assert.equal(years(post('We have 10 years of experience in robotics'), 10, '10 years of experience'), null);
  // no "experience" in the words, or a different number than the AI said
  assert.equal(years(post('This is a 10-12 week internship'), 10, '10-12 week internship'), null);
  assert.equal(years(post('2-3 years of experience'), 3, '2-3 years of experience'), null);
  // words that aren't in the post (copied from another post in the same request, or made up)
  assert.equal(years(post('Strong Excel skills.'), 5, '5 years of experience with Rust'), null);
  // 0 without the post saying no experience is needed, and odd numbers
  assert.equal(years(post('Experience with Python'), 0, 'Experience with Python'), null);
  assert.equal(years(post('2 years of experience'), 99, '2 years of experience'), null);
  assert.equal(years(post('2 years of experience'), 2, null), null);
  // a post with no text at all
  assert.equal(years({ description: null, requirements: [] }, 2, '2 years of experience'), null);
});

test('must-have skills are kept only if the post names them, and not as a nice-to-have', () => {
  const p = { description: 'Requirements:\n- Python and SQL\n- Excel\nPreferred qualifications:\n- Tableau\n- Git', requirements: [] };
  assert.deepEqual(checkMustSkills(p, ['Python', 'SQL', 'Excel', 'Tableau', 'Git', 'Rust']), ['Python', 'SQL', 'Excel']);
  // a "preferred" line, and "excel in" isn't the program Excel
  const q = { description: 'Java is a plus.\nYou excel in a team.\nMust know C++', requirements: [] };
  assert.deepEqual(checkMustSkills(q, ['Java', 'Excel', 'C++']), ['C++']);
  // each once, at most 5, and a whole tech stack (more than 10) counts as none
  const many = { description: 'Required: A1, B2, C3, D4, E5, F6, G7, H8, I9, J10, K11', requirements: [] };
  assert.deepEqual(checkMustSkills(many, ['A1', 'a1', 'B2', 'C3', 'D4', 'E5', 'F6']), ['A1', 'B2', 'C3', 'D4', 'E5']);
  assert.deepEqual(checkMustSkills(many, ['A1', 'B2', 'C3', 'D4', 'E5', 'F6', 'G7', 'H8', 'I9', 'J10', 'K11']), []);
  // never a link
  assert.deepEqual(checkMustSkills({ description: 'Required: www.example.com', requirements: [] }, ['www.example.com']), []);
});

test('the AI is sent the requirements first, then the lines that sound like them', () => {
  const long = 'We are a great company. '.repeat(200);
  const p = { description: `${long}\nQualifications: 2+ years of experience with SQL`, requirements: ['Knows Excel'] };
  const sent = excerptFor(p);
  assert.ok(sent.startsWith('Knows Excel\nQualifications: 2+ years of experience with SQL'), sent.slice(0, 80));
  assert.ok(sent.length <= 2500);
});

// Tests for high-school.ts: the grades, youngest age, and cost a post states, and a high
// schooler's grade from the class year on their profile.
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { costOf, gradeOf, gradesIn, gradesInWords, minimumAge } from './high-school.js';

test('the grades a post is for', () => {
  assert.deepEqual(gradesIn('In 9th to 11th grade when you apply'), [9, 10, 11]);
  assert.deepEqual(gradesIn('Open to students in grades 9-12.'), [9, 10, 11, 12]);
  assert.deepEqual(gradesIn('For 11th graders only'), [11]);
  assert.deepEqual(gradesIn('10th and 11th grade students'), [10, 11]);
  assert.deepEqual(gradesIn('9th, 10th, or 12th grade'), [9, 10, 12]);
  // nothing about grades, or numbers that aren't grades
  assert.equal(gradesIn('Software Engineering Intern'), null);
  assert.equal(gradesIn('A 3.5 GPA and a grade of B or better'), null);
  assert.equal(gradesIn('Room 11 on the 3rd floor'), null);
  assert.equal(gradesInWords([9, 10, 11]), '9th to 11th grade');
  assert.equal(gradesInWords([9, 12]), '9th and 12th grade');
  assert.equal(gradesInWords([9, 10, 12]), '9th, 10th, and 12th grade');
});

test('the youngest age a post takes', () => {
  assert.equal(minimumAge('Applicants must be 18 years of age or older.'), 18);
  assert.equal(minimumAge('You must be 18 to apply'), 18);
  assert.equal(minimumAge('Must be at least 16 years old'), 16);
  assert.equal(minimumAge('Open to students 18+'), 18);
  assert.equal(minimumAge('Ages 21 and over'), 21);
  // numbers that aren't an age
  assert.equal(minimumAge('Work at least 18 hours a week'), null);
  assert.equal(minimumAge('A 10-week summer program'), null);
  assert.equal(minimumAge('2+ years of experience'), null);
});

test('what a program costs', () => {
  assert.equal(costOf('Costs $5,793 · need-based financial aid'), 5793);
  assert.equal(costOf('Free · a stipend'), 0);
  assert.equal(costOf('Free'), 0);
  // a job that pays YOU says nothing about a cost
  assert.equal(costOf('$20/hr'), null);
  assert.equal(costOf(null), null);
});

test('a high schooler\'s grade, from the class year on their profile', () => {
  const nov2026 = new Date('2026-11-28T12:00:00');
  // the school year that ends in June 2027: the class of 2027 is in 12th grade
  assert.equal(gradeOf('2027', nov2026), 12);
  assert.equal(gradeOf('Class of 2028', nov2026), 11);
  assert.equal(gradeOf('2030', nov2026), 9);
  // in the spring it's still the same school year
  assert.equal(gradeOf('2028', new Date('2027-03-01T12:00:00')), 11);
  // written as a grade or a word
  assert.equal(gradeOf('11th grade'), 11);
  assert.equal(gradeOf('Junior'), 11);
  // anything else: we don't know
  assert.equal(gradeOf(''), null);
  assert.equal(gradeOf('2040', nov2026), null);
  assert.equal(gradeOf('soon'), null);
});

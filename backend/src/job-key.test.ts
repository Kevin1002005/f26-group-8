// NEW FILE 2026-12-04 (Anthony), for the change to simplifyTitle and simplifyOrganization in
// job-sources/shared.ts (search for "CHANGED 2026-12-04" there).
// Tests for jobKey in job-sources/shared.ts: how the importer decides two listings are the same job.
// run them:   cd backend  &&  npm test
// They use Node's own test tools (node:test), so there's nothing to install, and they never
// touch the database or the internet.
// The titles below are real ones from the job lists (2026-12-04), where the same job showed up
// twice on Opportunities because two lists worded it a little differently.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobKey } from './job-sources/shared.js';

// true if the importer would treat these two [company, title] listings as one job
const same = (a: [string, string], b: [string, string]) =>
  jobKey({ organization: a[0], title: a[1] }) === jobKey({ organization: b[0], title: b[1] });

test('the same job, written differently by two lists, counts as one', () => {
  // "&" and "and" (vanshb03 vs SimplifyJobs)
  assert.ok(same(['Chick-fil-A', 'Digital Transformation & Technology Software Engineer Intern'],
                 ['Chick-fil-A', 'Digital Transformation and Technology Software Engineer Intern - Summer 2027']));
  // "Intern" and "Internship"
  assert.ok(same(['OpenSesame', 'Product Internship - Summer 2027'], ['OpenSesame', 'Product Intern']));
  // the same words in a different order
  assert.ok(same(['Nelnet', 'Intern - Data Analytics'], ['Nelnet', 'Data Analytics Intern']));
  // company names written differently
  assert.ok(same(['Wellmark, Inc.', 'Security Analyst Internship'], ['Wellmark', 'Security Analyst Intern']));
  assert.ok(same(['U-Haul', 'Software Development Intern'], ['Uhaul', 'Software Development Internship']));
});

test('different jobs at one company stay apart', () => {
  // a word that's there twice still counts twice
  assert.ok(!same(['BNY', 'Product Management Intern - Program Management'], ['BNY', 'Product Management Intern']));
  assert.ok(!same(['AEI', 'Summer Intern: Center for Technology, Science, and Energy – Technology Policy'],
                  ['AEI', 'Summer Intern: Center for Technology, Science, and Energy – Science Policy']));
  // a co-op and an internship can be two different jobs
  assert.ok(!same(['Rivian', 'Software Engineering Co-op'], ['Rivian', 'Software Engineering Intern']));
  assert.ok(!same(['Stripe', 'Data Science Intern'], ['Stripe', 'Data Engineering Intern']));
});

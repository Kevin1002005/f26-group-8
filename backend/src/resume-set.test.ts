// Tests for resume-set.ts: checking a student's resumes before they're saved, and finding the
// main one (the one Best fit reads).
// run them:   cd backend  &&  npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanResume, cleanResumeSet, mainResumeOf, MOST_SLOTS, withMainResume, type ResumeSet } from './resume-set.js';

// A small resume, with a name so the tests can tell them apart
function resumeNamed(name: string) {
  return { contact: { name: name }, skills: [{ label: 'Languages', items: 'Python' }] };
}

test('one resume: only the known boxes are kept, as text', () => {
  const checked = cleanResume({ contact: { name: 'Sam', extra: 'dropped' }, education: [{ school: 'NEU', dates: 2026 }], junk: 1 });
  assert.ok('resume' in checked);
  assert.deepEqual(checked.resume, {
    contact: { name: 'Sam', location: '', email: '', phone: '', link: '' },
    education: [{ id: 1, school: 'NEU', location: '', degree: '', dates: '2026' }],
    experience: [],
    projects: [],
    skills: [],
  });
  assert.ok('problem' in cleanResume('not a resume'));
  assert.ok('problem' in cleanResume({ contact: { name: 'x'.repeat(201) } }));
});

test('a set of resumes is checked and kept in order, ids and names as they are', () => {
  const checked = cleanResumeSet({
    main: 4,
    slots: [
      { id: 4, name: 'Software jobs', resume: resumeNamed('Sam'), extra: 'dropped' },
      { id: 2, name: '', resume: resumeNamed('Sam R.') },
    ],
  });
  assert.ok('set' in checked);
  assert.equal(checked.set.main, 4);
  assert.deepEqual(checked.set.slots.map((slot) => [slot.id, slot.name]), [[4, 'Software jobs'], [2, '']]);
  assert.equal((checked.set.slots[1].resume.contact as { name: string }).name, 'Sam R.');
  // a slot keeps only id, name, and resume
  assert.deepEqual(Object.keys(checked.set.slots[0]), ['id', 'name', 'resume']);
});

test('a set that breaks the rules is turned away', () => {
  const one = { id: 1, name: 'A', resume: resumeNamed('A') };
  const problems = [
    { main: 1, slots: [] },                                              // none at all
    { main: 1, slots: Array.from({ length: MOST_SLOTS + 1 }, (_, place) => ({ ...one, id: place + 1 })) },  // too many
    { main: 1, slots: [one, { ...one }] },                               // the same id twice
    { main: 1, slots: [{ ...one, id: 1.5 }] },                           // not a whole number
    { main: 1, slots: [{ ...one, id: 0 }] },
    { main: 1, slots: [{ ...one, name: 'x'.repeat(41) }] },              // name too long
    { main: 1, slots: [{ ...one, name: 7 }] },                           // name not text
    { main: 2, slots: [one] },                                           // main isn't one of them
    { main: 1, slots: [{ ...one, resume: { contact: 'no' } }] },         // a broken resume inside
    { main: 1, slots: ['not a slot'] },
  ];
  for (const data of problems) {
    assert.ok('problem' in cleanResumeSet(data), JSON.stringify(data).slice(0, 80));
  }
  // exactly MOST_SLOTS is fine
  const five = Array.from({ length: MOST_SLOTS }, (_, place) => ({ ...one, id: place + 1 }));
  assert.ok('set' in cleanResumeSet({ main: 3, slots: five }));
});

test('the main resume, from either shape', () => {
  const old = resumeNamed('Old');
  // a row from before there could be more than one: it IS the main one
  assert.equal(mainResumeOf(old), old);
  const set = { main: 2, slots: [{ id: 1, name: 'A', resume: resumeNamed('A') }, { id: 2, name: 'B', resume: resumeNamed('B') }] };
  assert.deepEqual(mainResumeOf(set), resumeNamed('B'));
  // nothing saved, or something broken
  assert.equal(mainResumeOf(null), null);
  assert.equal(mainResumeOf(undefined), null);
  assert.equal(mainResumeOf({ main: 9, slots: [] }), null);
});

test('one resume sent from an older tab goes in as the main one, and the others stay', () => {
  const set = { main: 2, slots: [{ id: 1, name: 'A', resume: resumeNamed('A') }, { id: 2, name: 'B', resume: resumeNamed('B') }] };
  const sent = cleanResume(resumeNamed('New'));
  assert.ok('resume' in sent);
  // 'as ResumeSet': a set went in, so a set comes out
  const merged = withMainResume(set, sent.resume) as ResumeSet;
  assert.ok(Array.isArray(merged.slots));
  assert.equal(merged.main, 2);
  assert.equal(merged.slots.length, 2);
  assert.equal((merged.slots[0].resume.contact as { name: string }).name, 'A');
  assert.equal((merged.slots[1].resume.contact as { name: string }).name, 'New');
  // nothing saved yet, or an old row: the one resume is saved as it is
  assert.equal(withMainResume(null, sent.resume), sent.resume);
  assert.equal(withMainResume(resumeNamed('Old'), sent.resume), sent.resume);
});

test('a saved set that no longer passes the checks is never cut down to one resume', () => {
  // (only if the rules get stricter later: here, 6 resumes when the most is 5)
  const tooMany = { main: 1, slots: [1, 2, 3, 4, 5, 6].map((id) => ({ id, name: 'R' + id, resume: resumeNamed('R' + id) })) };
  const sent = cleanResume(resumeNamed('New'));
  assert.ok('resume' in sent);
  assert.equal(withMainResume(tooMany, sent.resume), null);
});

test('a problem inside one resume says which one', () => {
  const checked = cleanResumeSet({ main: 1, slots: [
    { id: 1, name: 'Software jobs', resume: resumeNamed('A') },
    { id: 2, name: 'Restaurant jobs', resume: { contact: { name: 'x'.repeat(201) } } },
  ] });
  assert.ok('problem' in checked);
  assert.match(checked.problem, /^In "Restaurant jobs": A "name" box is too long/);
  const untitled = cleanResumeSet({ main: 1, slots: [{ id: 1, name: '  ', resume: { contact: 'no' } }] });
  assert.ok('problem' in untitled);
  assert.match(untitled.problem, /^In "Untitled resume": /);
});

test('the order of the sections is kept, cleaned up, and only if the resume has one', () => {
  // a repeat and an unknown name are dropped, and the missing sections go at the end
  const checked = cleanResume({ contact: {}, order: ['experience', 'junk', 'experience', 'skills'] });
  assert.ok('resume' in checked);
  assert.deepEqual(checked.resume.order, ['experience', 'skills', 'education', 'projects']);
  // a resume without one stays without one
  const plain = cleanResume({ contact: {} });
  assert.ok('resume' in plain);
  assert.equal('order' in plain.resume, false);
  // anything but a list is refused
  assert.ok('problem' in cleanResume({ contact: {}, order: 'skills first' }));
});

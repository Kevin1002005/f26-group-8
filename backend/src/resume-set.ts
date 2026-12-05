// resume-set.ts checks resumes before they're saved, and finds a student's main resume.
// It doesn't touch the database, so its tests (resume-set.test.ts) can run without one.
//
// A student can keep more than one resume (one for software jobs, one for restaurant jobs...).
// They're all saved together in their one row of public.resumes (the "data" column), as a
// "resume set":
//   { main: 2, slots: [{ id: 1, name: "Software jobs", resume: {...} }, { id: 2, name: "", resume: {...} }] }
//   main    the id of the main resume: the one that matches My info, and the one Best fit reads
//   slots   1 to MOST_SLOTS resumes, each with its own id, a name only the student sees, and the
//           resume itself ({ contact, education, experience, projects, skills })
//
// Rows saved before there could be more than one hold just one resume, without "slots":
//   { contact, education, experience, projects, skills }
// That shape is still fine to save and read: it counts as a set with that one resume in it.
// (So nothing in the database had to change, and an open tab from before keeps working.)

// The boxes the Resume builder has (frontend/src/resume-storage.js, "blankResume"),
// and the most letters each one can hold. Real resumes never come close: these are
// here so nobody can store a novel (or junk) in the database. The builder's boxes stop at the
// same numbers ("mostLetters" and "mostEntries" in resume-storage.js), so change both together.
const CONTACT_BOXES: Record<string, number> = { name: 200, location: 200, email: 200, phone: 50, link: 300 };
const LIST_BOXES: Record<string, Record<string, number>> = {
  education: { school: 200, location: 200, degree: 300, dates: 100 },
  experience: { role: 200, organization: 200, location: 200, dates: 100, bullets: 4000 },
  projects: { name: 200, context: 200, dates: 100, bullets: 4000, link: 300 },
  skills: { label: 100, items: 1000 },
};
const MOST_ENTRIES = 30;   // in each section (education, experience, ...)

// The most resumes one student can keep, and the most letters in a resume's name
export const MOST_SLOTS = 5;
export const MOST_NAME_LETTERS = 40;
// The message when all of them together are too big (413). How big is too big is up to the
// database: its check (resumes.sql) allows 100,000 bytes for the whole row. The Resume builder
// shows the message as it is
export const TOO_BIG = 'All your resumes together are too long to save. Shorten one, or delete one you don\'t use.';

export type Resume = Record<string, unknown>;
export type Slot = { id: number; name: string; resume: Resume };
export type ResumeSet = { main: number; slots: Slot[] };

// true for a plain { } object (not null, and not a list)
function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// true if data is a set of resumes (it has a "slots" list), not one resume on its own
export function isResumeSet(data: unknown): data is Record<string, unknown> & { slots: unknown[] } {
  return isObject(data) && Array.isArray(data.slots);
}

// Copies one entry, keeping ONLY the boxes in "boxes", each as text. A number becomes
// text ("2026"); anything else (missing, null, a list...) becomes empty, the same as the
// Resume builder does. Gives back a message instead if a box is too long.
function copyBoxes(entry: Record<string, unknown>, boxes: Record<string, number>): Record<string, string> | string {
  const copy: Record<string, string> = {};
  for (const [box, most] of Object.entries(boxes)) {
    const value = entry[box];
    const text = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    if (text.length > most) return `A "${box}" box is too long (at most ${most} letters)`;
    copy[box] = text;
  }
  return copy;
}

// The resume's sections, in the order they print when a resume doesn't pick its own
// (frontend/src/resume-storage.js, "sectionOrder")
const SECTION_ORDER = ['education', 'projects', 'experience', 'skills'];

// A resume can pick the order of its sections ("order", changed by the arrows on each
// section in the Resume builder). This cleans it the same way the builder does (orderOf):
// each section exactly once, anything else dropped, missing ones added at the end.
// So a broken "order" can never hide a section, and nothing but section names is saved
function cleanOrder(order: unknown[]): string[] {
  const kept = order.filter(
    (key, place): key is string => typeof key === 'string' && SECTION_ORDER.includes(key) && order.indexOf(key) === place,
  );
  return [...kept, ...SECTION_ORDER.filter((key) => !kept.includes(key))];
}

// Checks ONE resume and builds a clean copy of it: only the known sections and boxes,
// so nothing else ever gets saved. Gives back { resume } or { problem } (a message for a 400)
export function cleanResume(data: unknown): { resume: Resume } | { problem: string } {
  if (!isObject(data)) return { problem: 'Send the resume as { data: { contact, education, ... } }' };

  const contact = data.contact ?? {};
  if (!isObject(contact)) return { problem: 'contact has to be { name, location, ... }' };
  const cleanContact = copyBoxes(contact, CONTACT_BOXES);
  if (typeof cleanContact === 'string') return { problem: cleanContact };
  const resume: Resume = { contact: cleanContact };

  for (const [section, boxes] of Object.entries(LIST_BOXES)) {
    const list = data[section] ?? [];
    if (!Array.isArray(list)) return { problem: `${section} has to be a list` };
    if (list.length > MOST_ENTRIES) return { problem: `${section} can have at most ${MOST_ENTRIES} entries` };
    const cleanList = [];
    for (const [place, entry] of list.entries()) {
      if (!isObject(entry)) return { problem: `Every ${section} entry has to be { ... }` };
      const cleanEntry = copyBoxes(entry, boxes);
      if (typeof cleanEntry === 'string') return { problem: cleanEntry };
      // numbered 1, 2, 3... in order, like the Resume builder does, so no two share an id
      cleanList.push({ id: place + 1, ...cleanEntry });
    }
    resume[section] = cleanList;
  }

  // The order of the sections, only if the resume has one (older resumes don't)
  if (data.order !== undefined) {
    if (!Array.isArray(data.order)) return { problem: 'order has to be a list of section names' };
    resume.order = cleanOrder(data.order);
  }
  return { resume };
}

// Checks a whole set of resumes (see the top of this file) and builds a clean copy.
// Gives back { set } or { problem }.
//   - 1 to MOST_SLOTS slots, each with its own whole-number id (1 to 1000)
//   - a name of at most MOST_NAME_LETTERS letters (empty is fine: the builder says "Untitled resume")
//   - main has to be one of the slots' ids
// Unlike the entries in a resume, the ids are NOT numbered again: "main" and the builder's
// "which one is open" point at them, so they have to stay the same from one save to the next
export function cleanResumeSet(data: unknown): { set: ResumeSet } | { problem: string } {
  if (!isResumeSet(data)) return { problem: 'Send your resumes as { data: { main, slots: [...] } }' };
  if (data.slots.length === 0) return { problem: 'Keep at least one resume' };
  if (data.slots.length > MOST_SLOTS) return { problem: `You can keep at most ${MOST_SLOTS} resumes` };

  const slots: Slot[] = [];
  for (const slot of data.slots) {
    if (!isObject(slot)) return { problem: 'Every resume has to be { id, name, resume }' };
    const id = slot.id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id < 1 || id > 1000) {
      return { problem: 'Every resume needs an id: a whole number from 1 to 1000' };
    }
    // .some: true if an earlier one already has this id
    if (slots.some((other) => other.id === id)) return { problem: 'Two resumes can\'t have the same id' };
    const name = slot.name ?? '';
    if (typeof name !== 'string') return { problem: 'A resume\'s name has to be text' };
    if (name.length > MOST_NAME_LETTERS) return { problem: `A resume's name can be at most ${MOST_NAME_LETTERS} letters` };
    const checked = cleanResume(slot.resume);
    // say which resume, so the student knows where to look (they can have 5)
    if ('problem' in checked) return { problem: `In "${name.trim() || 'Untitled resume'}": ${checked.problem}` };
    slots.push({ id: id, name: name, resume: checked.resume });
  }
  if (!slots.some((slot) => slot.id === data.main)) return { problem: 'main has to be the id of one of your resumes' };
  return { set: { main: data.main as number, slots: slots } };
}

// What's saved in a student's row, whichever shape it is, gives back their main resume
// (the one Best fit reads), or null if there isn't one.
// An old row (one resume, no "slots") is their main resume as it is
export function mainResumeOf(data: unknown): Resume | null {
  if (!isObject(data)) return null;
  if (!isResumeSet(data)) return data;
  // .find gives back the first slot whose id is main (undefined if none)
  const main = data.slots.find((slot) => isObject(slot) && slot.id === data.main);
  return isObject(main) && isObject(main.resume) ? main.resume : null;
}

// Puts one resume in as the main one, keeping the others. For a tab opened before there
// could be more than one resume: it still sends just one, and that one is the main one
// (it's the one it was showing). "saved" is what's in the row now.
// Gives back null if the saved set doesn't pass today's checks anymore (it passed when it
// was saved, so only if the rules get stricter later): then nothing should be saved, since
// putting just this one resume in would throw the student's other resumes away
export function withMainResume(saved: unknown, resume: Resume): Resume | ResumeSet | null {
  if (!isResumeSet(saved)) return resume;
  const checked = cleanResumeSet(saved);
  if ('problem' in checked) return null;
  const set = checked.set;
  return { main: set.main, slots: set.slots.map((slot) => (slot.id === set.main ? { ...slot, resume: resume } : slot)) };
}

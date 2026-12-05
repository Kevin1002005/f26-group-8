// resume-storage.js keeps the Resume builder's information (pages/ResumeBuilder.jsx).
// It's saved with your ACCOUNT (the backend's /api/resumes/me, plans.md Task
// F15), so it follows you to any device. It's also kept in this browser's
// storage (localStorage), so:
//   - the builder opens with your resume right away, and
//   - if the server can't be reached, your typing is still kept here, and is
//     sent to your account as soon as the server is back.
// A resume saved in this browser before accounts kept it is sent to your
// account the first time you open the builder (once).
//
// You can keep up to 5 resumes (one for software jobs, one for restaurant
// jobs...). They're all kept together, as a "resume set":
//   { main: 1, slots: [{ id: 1, name: "Software jobs", resume }, ...] }
//   main    the id of your MAIN resume: the one that matches My info
//           (data/profile-resume-sync.js), and the one Best fit reads
//   slots   your resumes: each has an id, a name only you see, and the resume
// One resume is the "Resume" shape in frontend/plans.md's shared contract:
//   { contact, education[], experience[], projects[], skills[] }
// (Before there could be more than one, just that one resume was saved. It's
// read as a set with that one in it, so nobody loses a resume they made.)
// Bullet points are kept as one piece of text with one bullet per line,
// because that's how you type them in the form.
//
// Every read and write is inside try/catch: the browser's storage can be
// turned off (some private windows). Then the builder still works, and your
// account still keeps it; this browser just won't have its own copy.

// useSyncExternalStore lets the page redraw when something outside React
// changes (here: "Saved to your account" and the like). See useResumeSync
import { useSyncExternalStore } from 'react';
// api() talks to the backend; canRetry says if a failed request is worth trying again
import { api, canRetry } from './api.js';
// accountKey and readAccountItem keep each account's resume apart
// (login-status.js): on a shared computer, the next person to log in gets
// their own resume, not yours. Yours stays for when you log back in.
// loggedInId says whose resume it is right now
import { accountKey, forgetAccountCopies, loggedInId, readAccountItem, useLoggedInId } from './login-status.js';

// The name they're saved under in localStorage (plus the account's id, added by
// accountKey). "resumes", with an s: since 2026-11-29 it holds all your resumes
const storageKey = 'scoutsearch-resumes';
// Saved as "yes" while this browser has changes your account doesn't have yet
// (you typed while the server couldn't be reached, or closed the tab right
// after typing). Then this browser's copy is the newest, and gets sent first
const unsentKey = 'scoutsearch-resumes-unsent';
// Which copy on your account this browser's copy started from (see "When two
// devices both change the resume" below)
const baseKey = 'scoutsearch-resumes-base';

// Before you could keep more than one resume, the one you had was saved under
// these names, without the "s". They're moved to the new names once (moveOldCopy),
// then deleted. New names, not the old ones: a tab left open from before still
// reads and writes the old names, and it can only understand one resume. If it
// shared the names, it would write one resume over all of yours in this browser.
// login-status.js knows both (it keeps unsent ones when you log out)
const oldNames = {
    [storageKey]: 'scoutsearch-resume',
    [unsentKey]: 'scoutsearch-resume-unsent',
    [baseKey]: 'scoutsearch-resume-base',
};

// Moves a resume saved under the old names over to the new ones (only if
// there's nothing under the new ones yet), then deletes the old ones
function moveOldCopy(account) {
    try {
        // readAccountItem also takes over a copy saved before each account had
        // its own (no id in the name), like before
        if (readAccountItem(oldNames[storageKey], account) === null) return;
        if (localStorage.getItem(accountKey(storageKey, account)) === null) {
            for (const [newName, oldName] of Object.entries(oldNames)) {
                const value = localStorage.getItem(accountKey(oldName, account));
                if (value !== null) localStorage.setItem(accountKey(newName, account), value);
            }
        }
        for (const oldName of Object.values(oldNames)) localStorage.removeItem(accountKey(oldName, account));
    } catch {
        // Storage is off: there's nothing to move
    }
}

// When this browser can't keep your resumes (its storage is full or turned
// off), the newest ones are kept here in memory instead, until a save to the
// browser works again. Without this, saving My info could start from "you have
// no resume" and send one resume over all of yours
const copyInMemory = new Map();

// A made-up example, so a new visitor sees how a finished resume looks.
// Everything in it is invented on purpose (the team's rule: examples are
// clearly fake, never a real person's details).
export const exampleResume = {
    contact: {
        name: 'Jamie Rivera',
        location: 'Boston, MA',
        email: 'jamie.rivera@example.com',
        phone: '',
        link: 'linkedin.com/in/jamie-rivera-example',
    },
    education: [
        {
            id: 1,
            school: 'Northeastern University',
            location: 'Boston, MA',
            degree: 'Bachelor of Science in Computer Science',
            dates: 'Sep 2026 – Present',
        },
    ],
    projects: [
        {
            id: 1,
            name: 'Study Buddy',
            context: 'Campus Hackathon',
            dates: 'Nov 2026',
            bullets: 'Co-built a web app that matches students into study groups by class and schedule.\nBuilt the sign-up flow and the group chat page in React.\nDeployed the app and wrote the setup guide for the team.',
            link: 'github.com/example/study-buddy',
        },
        {
            id: 2,
            name: 'Budget Tracker',
            context: 'Personal project',
            dates: 'Aug 2026',
            bullets: 'Made a budgeting site that sorts spending into categories and shows a monthly chart.\nUsed JavaScript, HTML, and CSS, and made every page work with a keyboard.',
            link: '',
        },
    ],
    experience: [
        {
            id: 1,
            role: 'Library Assistant',
            organization: 'Westbrook Public Library',
            location: 'Boston, MA',
            dates: 'Jun 2025 – Present',
            bullets: 'Helped visitors find books and use the computers, about 40 people a shift.\nRan a weekly coding club for middle schoolers.',
        },
        {
            id: 2,
            role: 'Cashier',
            organization: 'Harbor Street Bakery',
            location: 'Quincy, MA',
            dates: 'Jun 2024 – May 2025',
            bullets: 'Handled orders and payments during busy weekend mornings.\nTrained two new team members on the register.',
        },
    ],
    skills: [
        { id: 1, label: 'Languages', items: 'Python, JavaScript, HTML, CSS' },
        { id: 2, label: 'Tools', items: 'Git, GitHub, VS Code, Figma' },
        { id: 3, label: 'Concepts', items: 'Front-End Development, Accessibility (WCAG), Responsive Design' },
    ],
};

// An empty resume, for "Start from scratch". One empty entry in each
// section, so the form shows the boxes to fill in
export const blankResume = {
    contact: { name: '', location: '', email: '', phone: '', link: '' },
    education: [{ id: 1, school: '', location: '', degree: '', dates: '' }],
    projects: [{ id: 1, name: '', context: '', dates: '', bullets: '', link: '' }],
    experience: [{ id: 1, role: '', organization: '', location: '', dates: '', bullets: '' }],
    skills: [{ id: 1, label: 'Languages', items: '' }],
};

// ---------- The order of the sections ----------
// A resume can say which order its sections go in, top to bottom, in
// "order", like ['experience', 'education', 'projects', 'skills']. (A student
// with a job but no degree yet might want Experience first.) The arrows on
// each section in the builder change it.
// Resumes saved before this was added, the example, and a new blank one have
// no "order": they use this one. (Contact is always first, so it isn't here)
export const sectionOrder = ['education', 'projects', 'experience', 'skills'];

// The order of a resume's sections: its own "order", cleaned up so it always
// has each section exactly once. Anything that isn't a section is dropped,
// repeats are dropped, and a missing section is added at the end. So an old
// or broken "order" can never hide a section or show one twice.
// (backend/src/resume-set.ts cleans it the same way, cleanOrder)
export function orderOf(resume) {
    const saved = Array.isArray(resume.order) ? resume.order : [];
    // .filter keeps a key only if it's a section and its first time in the list
    const kept = saved.filter((key, place) => sectionOrder.includes(key) && saved.indexOf(key) === place);
    // Then any section that wasn't there, in the usual order
    return [...kept, ...sectionOrder.filter((key) => !kept.includes(key))];
}

// Copies one entry, keeping only the boxes "blank" has, each one as text.
// Text stays, and a number is turned into text ("2026"). Anything else (a
// missing box, null, a list, an object) becomes empty, so the page's .trim()
// and form boxes always work and the resume never says "[object Object]"
function fillBoxes(blank, entry) {
    const filled = {};
    for (const key of Object.keys(blank)) {
        const value = entry[key];
        filled[key] = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    }
    return filled;
}

// Fills in anything missing from a saved resume (an older version, or one
// saved halfway). Without this, one missing box crashes the whole page.
// The ids are numbered again (1, 2, 3...) so no two entries share one
function fillGaps(saved) {
    // One list, like "projects": only real entries, each with every box
    function fillList(key) {
        const list = Array.isArray(saved[key]) ? saved[key] : [];
        return list
            .filter((entry) => entry && typeof entry === 'object')
            .map((entry, place) => ({ ...fillBoxes(blankResume[key][0], entry), id: place + 1 }));
    }
    const filled = {
        contact: fillBoxes(blankResume.contact, saved.contact),
        education: fillList('education'),
        projects: fillList('projects'),
        experience: fillList('experience'),
        skills: fillList('skills'),
    };
    // The order of the sections, cleaned up (orderOf above). Only if it has
    // one: a resume without "order" stays without it, so it looks the same as
    // the copy on the server (which has none either) and isn't counted as changed
    if (saved.order !== undefined) filled.order = orderOf(saved);
    return filled;
}

// A quick check that something really is a resume, in case something else
// got saved there. Gives back a full resume (fillGaps), or null
function asResume(saved) {
    return saved && typeof saved === 'object' && typeof saved.contact === 'object' && saved.contact !== null
        ? fillGaps(saved)
        : null;
}

// ---------- More than one resume ----------

// The most resumes you can keep, and the most letters in a resume's name
// (the backend checks the same, backend/src/resume-set.ts)
export const mostResumes = 5;
export const mostNameLetters = 40;

// The most letters each box can hold, and the most entries in each section
// (schools, jobs, skills lines...). The backend refuses to save anything
// longer (backend/src/resume-set.ts, the same numbers), so the form's boxes
// stop there instead of letting you type something that can't be saved.
// Real resumes never come close
export const mostLetters = {
    contact: { name: 200, location: 200, email: 200, phone: 50, link: 300 },
    education: { school: 200, location: 200, degree: 300, dates: 100 },
    experience: { role: 200, organization: 200, location: 200, dates: 100, bullets: 4000 },
    projects: { name: 200, context: 200, dates: 100, bullets: 4000, link: 300 },
    skills: { label: 100, items: 1000 },
};
export const mostEntries = 30;

// A set with just this one resume in it: your main one, called "My resume"
export function setOf(resume) {
    return { main: 1, slots: [{ id: 1, name: 'My resume', resume: resume }] };
}

// Your main resume's slot in a set ({ id, name, resume })
export function mainSlotOf(resumes) {
    return resumes.slots.find((slot) => slot.id === resumes.main) ?? resumes.slots[0];
}

// What a resume is called in the menu and in messages: its name, or
// "Untitled resume" if you haven't given it one
export function nameOf(slot) {
    return slot.name.trim() || 'Untitled resume';
}

// The same check as asResume, for a whole set. Gives back a full, tidy set,
// or null. One resume on its own (saved before there could be more than one)
// becomes a set with that one in it. Broken slots are skipped, and if "main"
// isn't one of them anymore, the first one is the main one
function asResumeSet(saved) {
    if (!saved || typeof saved !== 'object' || !Array.isArray(saved.slots)) {
        const resume = asResume(saved);
        return resume ? setOf(resume) : null;
    }
    const slots = [];
    for (const slot of saved.slots) {
        if (slots.length === mostResumes) break;
        if (!slot || typeof slot !== 'object') continue;
        const resume = asResume(slot.resume);
        // a whole number from 1 to 1000 that no other slot has (like the backend)
        const goodId = Number.isInteger(slot.id) && slot.id >= 1 && slot.id <= 1000 && !slots.some((other) => other.id === slot.id);
        if (!resume || !goodId) continue;
        const name = typeof slot.name === 'string' ? slot.name.slice(0, mostNameLetters) : '';
        slots.push({ id: slot.id, name: name, resume: resume });
    }
    if (slots.length === 0) return null;
    const main = slots.some((slot) => slot.id === saved.main) ? saved.main : slots[0].id;
    return { main: main, slots: slots };
}

// Gives back all your saved resumes (a set), or null if nothing is saved yet
// (or the saved text is broken). account is whose (leave it out for whoever is logged in)
export function loadResumes(account = loggedInId()) {
    // The copy in memory is newer than the browser's, if there is one (see copyInMemory)
    if (copyInMemory.has(account)) return copyInMemory.get(account);
    moveOldCopy(account);
    try {
        return asResumeSet(JSON.parse(localStorage.getItem(accountKey(storageKey, account))));
    } catch {
        return null;
    }
}

// Keeps a copy of your resumes in this browser. Gives back false if its storage
// is full or turned off (then memory keeps them). unsent: true also marks them
// as newer than your account's
function keepHere(account, resumes, unsent) {
    try {
        localStorage.setItem(accountKey(storageKey, account), JSON.stringify(resumes));
        if (unsent) localStorage.setItem(accountKey(unsentKey, account), 'yes');
        else localStorage.removeItem(accountKey(unsentKey, account));
        copyInMemory.delete(account);
        return true;
    } catch {
        copyInMemory.set(account, resumes);
        return false;
    }
}

// Saves all your resumes (the whole set, even if only one changed): in this
// browser now, and to your account a moment after you stop typing (see
// sendSoon). Gives back true if this browser saved them, or false if its
// storage is full or turned off, so the page can warn you.
// account is whose they are (the one logged in now, unless you pass one)
export function saveResumes(resumes, account = loggedInId()) {
    if (account) sendSoon(account, resumes);
    return keepHere(account, resumes, true);
}


// ---------- Saving to your account ----------

// How saving to your account is going, for the line on the Resume builder:
//   state    "waiting" (nothing known yet), "saved" (your account has the
//            newest), "offline" (the server can't be reached: it's kept in this
//            browser for now), "problem" (the server said no, see message), or
//            "clash" (another device saved a different one first, see below)
//   message  the server's reason, for "problem"
//   otherSavedAt  for "clash": when the other device saved its copy
//   otherNames    for "clash": the names of the resumes in the other device's
//                 copy, so the page can show what each choice keeps
const startingStatus = { account: null, state: 'waiting', message: '', otherSavedAt: null, otherNames: [] };
let status = startingStatus;
const listeners = new Set();
function setStatus(account, state, message = '', otherSavedAt = null, otherNames = []) {
    status = { account: account, state: state, message: message, otherSavedAt: otherSavedAt, otherNames: otherNames };
    for (const listener of listeners) listener();
}

// ---------- When two devices both change the resume ----------
// Each save says which copy on your account it started from ("the base": that
// copy's updated_at time, or null for "there was none"). If another device
// saved in between, the backend doesn't save over it. It answers 409 with its
// copy instead, and the Resume builder asks which one to keep (see keepThisResume
// and takeOtherResume). Until you pick, nothing is lost: this browser keeps yours,
// and your account keeps the other.

// Saved as "scoutsearch-resumes-base:<id>" (baseKey, at the top).
// The same, in memory, for when the browser won't save it
const baseInMemory = new Map();
// The base for this account: a time, null (your account had none), or
// undefined (not known: this browser has never synced)
function readBase(account) {
    moveOldCopy(account);
    try {
        const text = localStorage.getItem(accountKey(baseKey, account));
        if (text !== null) return JSON.parse(text);
    } catch {
        // storage is off, or the text is broken: use memory
    }
    return baseInMemory.get(account);
}
function writeBase(account, base) {
    baseInMemory.set(account, base);
    try {
        localStorage.setItem(accountKey(baseKey, account), JSON.stringify(base));
    } catch {
        // storage is off: memory has it
    }
}
// The other device's copy, while the page is asking which one to keep
// ({ account, resume: { data, updated_at } }), or null
let clash = null;

// The newest change that hasn't been sent yet ({ account, resumes }), or null
let waiting = null;
// The timer for "send it a moment after you stop typing"
let typingTimer = null;
// Sending goes one at a time, in order: each send waits for the one before
let sendLine = Promise.resolve();
// The timer for "try again later" (when the server couldn't be reached)
let retryTimer = null;

// Does the browser have changes your account doesn't have yet?
function isUnsent(account) {
    moveOldCopy(account);
    try {
        return localStorage.getItem(accountKey(unsentKey, account)) === 'yes';
    } catch {
        // Storage is off: only what's waiting in memory counts
        return waiting !== null && waiting.account === account;
    }
}
function markSent(account) {
    try {
        localStorage.removeItem(accountKey(unsentKey, account));
    } catch {
        // Nothing to remove
    }
}

// Sends your resumes 1.5 seconds after the last change, so typing a sentence
// is one save, not one per letter
function sendSoon(account, resumes) {
    waiting = { account: account, resumes: resumes };
    clearTimeout(typingTimer);
    typingTimer = setTimeout(sendNow, 1500);
}

// Sends what's waiting, right now. keepalive: true lets the browser finish
// sending even if the tab is closing (see "visibilitychange" below).
// Gives back a promise that's done when it's sent (or failed)
function sendNow(options = {}) {
    clearTimeout(typingTimer);
    sendLine = sendLine.then(async () => {
        const job = waiting;
        if (!job) return;
        // Someone else is logged in now: leave it. It's still saved in this
        // browser, marked unsent, so it's sent when that account opens the builder again
        if (loggedInId() !== job.account) {
            waiting = null;
            return;
        }
        waiting = null;
        // Which copy this one started from (see "When two devices...")
        // Not known counts as "there was none", so it never saves over one by accident
        const base = readBase(job.account) ?? null;
        try {
            const answer = await api('/resumes/me', {
                method: 'PUT',
                body: JSON.stringify({ data: job.resumes, base_updated_at: base }),
                keepalive: options.keepalive === true,
                asUser: job.account,
            });
            clearTimeout(retryTimer);
            // The account's copy is now this one: the next save starts from it
            writeBase(job.account, answer.resume.updated_at);
            clash = null;
            // Only "sent" if nothing newer came in while this was on its way
            if (waiting === null) {
                markSent(job.account);
                setStatus(job.account, 'saved');
            }
            // Logged out while it was on its way: Log out kept this browser's copy
            // only because it hadn't reached the account yet. Now it has, so it goes
            // (unless a newer change is still waiting to be sent)
            if (loggedInId() !== job.account) forgetAccountCopies(job.account, { keepUnsent: true });
        } catch (error) {
            if (error.status === 409 && error.body?.resume) {
                // Another device saved a different one first. Keep both (yours
                // here, theirs on the account) and let the page ask which to keep
                clash = { account: job.account, resume: error.body.resume };
                // The names of the other device's resumes: "Keep this device's
                // version" replaces ALL of them, so the page shows what each side has
                const theirs = asResumeSet(error.body.resume.data);
                setStatus(job.account, 'clash', '', error.body.resume.updated_at, theirs ? theirs.slots.map(nameOf) : []);
            } else if (canRetry(error)) {
                // Put it back (unless something newer is waiting), and try again in 30 seconds
                if (waiting === null) waiting = job;
                setStatus(job.account, 'offline');
                clearTimeout(retryTimer);
                retryTimer = setTimeout(sendNow, 30000);
            } else {
                // The server looked at it and said no (a box is too long, or all
                // of them together are). It stays in this browser, and the next change
                // is sent again. 413 means "too big" (from express.json or our backend)
                const message = error.status === 413
                    ? "All your resumes together are too long to save. Shorten one, or delete one you don't use."
                    : error.message;
                setStatus(job.account, 'problem', message);
            }
        }
    });
    return sendLine;
}

// Gets the builder in step with your account (watchAccountResume runs it when
// the page opens, and whenever you come back to its tab). Gives back a promise
// of the account's resumes when they're different from this browser's (the
// page should show them), or null when there's nothing to change
async function syncResume() {
    const account = loggedInId();
    if (!account) return null;

    // 1. This browser has changes your account doesn't have: send them. They
    //    win, because they're the newest you typed
    if (isUnsent(account)) {
        const local = loadResumes(account);
        if (local && waiting === null) waiting = { account: account, resumes: local };
        await sendNow();
        return null;
    }

    // 2. Ask your account for its resume
    let answer;
    try {
        answer = await api('/resumes/me', { asUser: account });
    } catch (error) {
        setStatus(account, canRetry(error) ? 'offline' : 'problem', error.message);
        return null;
    }
    // You typed while the answer was on its way, or logged out: your typing
    // wins (it's sent in a moment), so leave everything as it is
    if (isUnsent(account) || waiting !== null || loggedInId() !== account) return null;

    const fromAccount = asResumeSet(answer.resume?.data);
    const local = loadResumes(account);
    // This browser is now in step with the account: the next save starts from
    // its copy (or from "there's none")
    writeBase(account, fromAccount ? answer.resume.updated_at : null);
    if (fromAccount) {
        // Your account has one: that's the newest (maybe from another device).
        // Keep a copy here too
        setStatus(account, 'saved');
        if (JSON.stringify(fromAccount) === JSON.stringify(local)) return null;
        keepHere(account, fromAccount, false);
        return fromAccount;
    }
    if (local) {
        // Your account has none yet, but this browser does (made before accounts
        // kept resumes): send it to your account, once
        waiting = { account: account, resumes: local };
        await sendNow();
        return null;
    }
    // Nothing anywhere yet: the builder shows the example, and nothing is saved
    // until you change something
    setStatus(account, 'waiting');
    return null;
}

// Changes your MAIN resume from outside the Resume builder (profile-resume-sync.js
// uses it when you save your profile, so your name, school, and skills show up
// in the builder too; your other resumes stay as they are). It first gets in
// step with your account, so it changes your newest resume, not an old copy.
// change(resume) is given your main resume (or null if you don't have one yet)
// and gives back the new one, or null for "no change". The new one is saved the
// same way the builder saves: here right away, and to your account a moment later.
// account is whose resume to change (the one logged in now, unless you pass one).
// A page that waited for something first (saving your profile) passes the account
// it read BEFORE waiting: if someone else has logged in since, nothing changes,
// so your details never end up on their resume
export async function updateResume(change, account = loggedInId()) {
    if (!account || loggedInId() !== account) return;
    const fromAccount = await syncResume();
    if (loggedInId() !== account) return;
    // Your account's resumes if syncResume just got different ones, or else
    // this browser's (or memory's) copy. Using what syncResume got matters: it
    // means "change your newest resumes", never "you have none, start one"
    // (which would send one resume over all of yours)
    const resumes = fromAccount ?? loadResumes(account);
    const changed = change(resumes ? mainSlotOf(resumes).resume : null);
    if (!changed) return;
    // Put it in as the main one (or start a set with it)
    saveResumes(resumes
        ? { ...resumes, slots: resumes.slots.map((slot) => (slot.id === resumes.main ? { ...slot, resume: changed } : slot)) }
        : setOf(changed), account);
}

// "Keep this device's version" (after a clash): save this browser's resumes
// over the other device's. resumes is what the page has now (all of them). It's
// sent as starting from the other copy, so it goes through (unless a third save
// came in meanwhile: then the page asks again)
export function keepThisResume(resumes) {
    const account = loggedInId();
    if (!clash || clash.account !== account) return Promise.resolve();
    writeBase(account, clash.resume.updated_at);
    waiting = { account: account, resumes: resumes };
    return sendNow();
}

// "Use the other version" (after a clash): this browser takes the account's
// copy of your resumes instead, and drops its own. Gives back those resumes for
// the page to show, or null if there's no clash anymore
export function takeOtherResume() {
    const account = loggedInId();
    if (!clash || clash.account !== account) return null;
    const theirs = asResumeSet(clash.resume.data);
    if (!theirs) return null;
    keepHere(account, theirs, false);
    writeBase(account, clash.resume.updated_at);
    waiting = null;
    clearTimeout(typingTimer);
    clash = null;
    setStatus(account, 'saved');
    return theirs;
}

// Runs syncResume when the Resume builder opens and whenever you come back to
// its tab (to pick up changes from your other devices), and hands the
// account's resumes to "callback" when the page should show them.
// Gives back a function that stops, for useEffect's clean-up
export function watchAccountResume(callback) {
    let stopped = false;
    function check() {
        syncResume().then((fromAccount) => {
            if (!stopped && fromAccount) callback(fromAccount);
        });
    }
    function handleVisible() {
        if (document.visibilityState === 'visible') check();
    }
    check();
    document.addEventListener('visibilitychange', handleVisible);
    return () => {
        stopped = true;
        document.removeEventListener('visibilitychange', handleVisible);
    };
}

// Leaving the tab (switching tabs, closing it, or a phone going to the home
// screen): send what's waiting right away instead of in 1.5 seconds, so it
// isn't lost if the tab is closed. keepalive lets it finish after the tab is gone.
// (Resumes over 64 KB together can't use keepalive; it's still kept in this browser,
// marked unsent, and sent the next time you open the builder)
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && waiting !== null) sendNow({ keepalive: true });
});
// Back online: send what's waiting right away
window.addEventListener('online', () => {
    if (waiting !== null) sendNow();
});

// A React "hook" for the Resume builder: how saving to your account is going
// ({ state, message }, see "status" above). The page redraws when it changes
function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}
export function useResumeSync() {
    const account = useLoggedInId();
    const current = useSyncExternalStore(subscribe, () => status);
    return current.account === account ? current : startingStatus;
}

// Keeps two open tabs in step: runs "callback" with your newest resumes
// whenever ANOTHER tab saves them. (The browser's "storage" event only fires
// in the other tabs, never in the tab that saved.) Without this, the tab you
// typed in last would quietly overwrite the other tab's changes.
// Gives back a function that stops listening, for useEffect's clean-up
export function watchOtherTabs(callback) {
    function handleStorage(event) {
        // event.key is the name that changed (null means everything was cleared)
        if (event.key === accountKey(storageKey) || event.key === null) {
            // The other tab could save, so the browser's copy is the newest now,
            // not one this tab kept in memory
            copyInMemory.delete(loggedInId());
            callback(loadResumes());
        }
    }
    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
}

// employer-company.js loads and saves an employer's company profile: what the
// Company profile page (pages/employer/CompanyProfile.jsx) shows and edits.
// It's saved with the ACCOUNT on the backend (GET and PUT /api/employer/company),
// and only employer accounts can use it (the backend checks).
// Unlike profile.js, this browser keeps NO copy of it: it has a business email and
// a phone number, and an employer only opens it now and then.
//
// Who sees what (the Company profile page tags each box with this):
//   Shown to students:        company name, the website's name (like "bakery.com"),
//                             About, and headquarters, next to the "Verified employer" badge
//   Only ScoutSearch sees:    industry, company size, contact name, business email, phone
// The four boxes shown to students lock once the organization is verified: they're
// what our team checked, so only the team changes them after that (the server
// refuses with 409, LOCKED_ONCE_VERIFIED in backend/src/employer.ts).
//
// How to use it:
//   const answer = await loadCompany();     { company, status, note } (throws an Error if it can't)
//   const saved = await saveCompany(fields) the saved company (throws an Error from api(), see saveCompany)
//   teamEmail                               the ScoutSearch team's contact email, or '' (see below)

// api() talks to our backend (api.js)
import { api } from '../api.js';
// loggedInId says whose account it is (login-status.js)
import { loggedInId } from '../login-status.js';
// Everything legal.js exports, as one object. The team's contact email is in
// there (see teamEmail below), and reading it this way can't break the site if
// it's ever moved or renamed
import * as legalFacts from './legal.js';

// ---------- The boxes ----------

// The sizes the backend accepts (and the words the page shows for each)
export const companySizes = [
    { value: '1-10', label: '1 to 10 people' },
    { value: '11-50', label: '11 to 50 people' },
    { value: '51-200', label: '51 to 200 people' },
    { value: '201-500', label: '201 to 500 people' },
    { value: '501-1000', label: '501 to 1,000 people' },
    { value: '1001-5000', label: '1,001 to 5,000 people' },
    { value: '5001+', label: 'More than 5,000 people' },
];

// The most letters each box can hold. The boxes use these as maxLength, and
// the database checks the same numbers (backend/sql/employer-portal.sql)
export const companyMost = {
    company_name: 100,
    website: 200,
    industry: 100,
    description: 2000,
    headquarters: 200,
    contact_name: 100,
    business_email: 254,
    contact_phone: 30,
};

// A company profile with nothing filled in yet. The names are the backend's
export const emptyCompany = {
    company_name: '',
    website: '',
    industry: '',
    description: '',
    company_size: '',
    headquarters: '',
    contact_name: '',
    business_email: '',
    contact_phone: '',
};

// Fills in anything missing (or not text) from the server's answer, so the
// page never crashes on a company that's only partly filled in. ('' instead of null)
function fillCompany(saved) {
    const data = saved && typeof saved === 'object' ? saved : {};
    const filled = {};
    for (const name of Object.keys(emptyCompany)) {
        filled[name] = typeof data[name] === 'string' ? data[name] : '';
    }
    return filled;
}

// ---------- Loading and saving ----------

// Asks the server for this account's company profile.
// Gives back { company, status, note }: company is filled in like emptyCompany,
// status is the employer status ('awaiting', 'verified', ...), and note is the
// team's reason when there is one
export async function loadCompany(account = loggedInId()) {
    const answer = await api('/employer/company', { asUser: account });
    // Our backend always answers with an employer status. Anything else didn't come from it
    if (!answer || typeof answer !== 'object' || !('employer_status' in answer)) {
        throw new Error("Couldn't reach the server. Try again in a minute.");
    }
    return {
        company: fillCompany(answer.company),
        status: answer.employer_status ?? 'awaiting',
        note: typeof answer.employer_note === 'string' ? answer.employer_note : '',
    };
}

// Saves the whole company profile. fields is like emptyCompany. Empty boxes are
// sent as null ("nothing here"), so the server doesn't store blank text.
// Gives back the saved company (filled in like emptyCompany), or throws the Error
// from api(): error.message can be shown on the page, and error.body.field says
// which box the server didn't accept ('website', 'business_email', ...).
// error.status: 400 a box is wrong, 403 the account can't make changes right now,
// 409 a locked box (name, website, About, or headquarters) can't change after
// verification (error.body.field says which), or the account just changed
export async function saveCompany(fields, account = loggedInId()) {
    const body = {};
    for (const name of Object.keys(emptyCompany)) {
        const value = typeof fields[name] === 'string' ? fields[name].trim() : '';
        body[name] = value === '' ? null : value;
    }
    const answer = await api('/employer/company', {
        method: 'PUT',
        body: JSON.stringify(body),
        asUser: account,
    });
    // A saved company always comes back
    if (!answer?.company || typeof answer.company !== 'object') {
        throw new Error("Couldn't reach the server. Try again in a minute.");
    }
    return fillCompany(answer.company);
}

// ---------- Small helpers for the page ----------

// The part of a website students see: "https://www.bakery.com/about" -> "bakery.com".
// Also works for what's being typed ("bakery.com", no https:// yet). '' if it isn't a web address
export function websiteName(website) {
    const text = typeof website === 'string' ? website.trim() : '';
    if (text === '') return '';
    try {
        // new URL() needs the "https://" at the start; the server adds it too
        const address = new URL(/^https?:\/\//i.test(text) ? text : 'https://' + text);
        return address.hostname.replace(/^www\./i, '');
    } catch {
        return '';
    }
}

// ---------- The team's contact email ----------

// The ScoutSearch team's contact email: the employer pages show it so a company
// can reach a person (to ask why it wasn't verified, or to change a locked box).
// It lives in legal.js as legal.teamEmail (empty "" until Kevin picks the inbox).
// While it's empty or missing, the pages show no email at all.
// { ...legalFacts } copies legal.js's exports into a plain object, so asking for
// one that isn't there yet just gives undefined
function readTeamEmail() {
    const facts = { ...legalFacts };
    const found = facts.teamEmail ?? facts.legal?.teamEmail;
    return typeof found === 'string' ? found.trim() : '';
}
export const teamEmail = readTeamEmail();

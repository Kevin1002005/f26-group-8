// admin.js loads and changes what the admin page (pages/admin/AdminReview.jsx)
// works with: employer accounts, listings, and reports (backend/src/admin.ts).
// Only admin accounts can use these (the backend checks, every time).
// Like employer-company.js, this browser keeps NO copy: it's other people's
// details (emails, phone numbers), and the list changes whenever an admin acts.
//
// How to use it:
//   const employers = await listEmployers('awaiting')   the list (throws an Error if it can't)
//   const answer = await setEmployerStatus(id, 'verified', '', employer.companyVersion)
//                                                       { employer, hidden } (throws, see below)
//   employerStatuses                                    the filter's choices and their words
//   jobStatusWords                                      the words for each listing status
//   mostNoteLetters                                     the longest note (500)

// api() talks to our backend (api.js)
import { api } from '../api.js';
// loggedInId says whose account it is (login-status.js)
import { loggedInId } from '../login-status.js';

// ---------- Words ----------

// The four states an employer account can be in, in the order the filter shows
// them, with the words the admin page uses for each. ('' is "All", in the filter only)
export const employerStatuses = [
    { value: 'awaiting', label: 'Waiting for review' },
    { value: 'verified', label: 'Verified' },
    { value: 'rejected', label: 'Needs changes' },
    { value: 'suspended', label: 'Suspended' },
];

// A listing's statuses, in the order the page lists the counts. The words are
// the same ones employers see for their own listings
export const jobStatusWords = {
    open: 'Live',
    pending: 'Waiting for review',
    paused: 'Paused',
    closed: 'Closed',
    rejected: 'Needs changes',
    draft: 'Drafts',
};

// The longest note an admin can write (the backend and the database check the same number)
export const mostNoteLetters = 500;

// ---------- Making sure an answer looks right ----------

// Text, or '' for anything else (so the page never shows "null")
function text(value) {
    return typeof value === 'string' ? value : '';
}

// Fills in anything missing from one employer the server sent, so the page
// never crashes on a company that's only partly filled in. Every piece of text
// becomes '' when it's missing, every count 0, and flags a list of sentences
function fillEmployer(saved) {
    const data = saved && typeof saved === 'object' ? saved : {};
    const company = data.company && typeof data.company === 'object' ? data.company : {};
    const counts = data.job_counts && typeof data.job_counts === 'object' ? data.job_counts : {};
    const filledCompany = {};
    for (const name of ['website', 'industry', 'description', 'company_size', 'headquarters', 'contact_name', 'business_email', 'contact_phone', 'attested_at']) {
        filledCompany[name] = text(company[name]);
    }
    const filledCounts = {};
    for (const status of Object.keys(jobStatusWords)) {
        filledCounts[status] = Number.isInteger(counts[status]) ? counts[status] : 0;
    }
    return {
        id: text(data.id),
        loginEmail: text(data.login_email),
        companyName: text(data.company_name),
        status: text(data.employer_status),
        note: text(data.employer_note),
        requestedAt: text(data.requested_at),
        reviewedAt: text(data.reviewed_at),
        company: filledCompany,
        // Which version of the company profile this is (0 = none yet). Verifying
        // sends it back, so the server can refuse if it changed since (see below)
        companyVersion: Number.isInteger(data.company_version) ? data.company_version : 0,
        jobCounts: filledCounts,
        flags: Array.isArray(data.flags) ? data.flags.filter((flag) => typeof flag === 'string') : [],
    };
}

// ---------- Asking the server ----------

// The employer accounts in one state ('awaiting', 'verified', 'rejected',
// 'suspended'), or every one ('' or nothing). Gives back a list, each one like
// fillEmployer above. Throws the Error from api() if it can't: error.message can
// be shown on the page
export async function listEmployers(status = '', account = loggedInId()) {
    // encodeURIComponent: the status goes in the web address, so it's written
    // the safe way (it's always one of the words above anyway)
    const query = status ? '?status=' + encodeURIComponent(status) : '';
    const answer = await api('/admin/employers' + query, { asUser: account });
    // Our backend always answers with a list. Anything else didn't come from it
    if (!answer || !Array.isArray(answer.employers)) {
        throw new Error("Couldn't reach the server. Try again in a minute.");
    }
    return answer.employers.map(fillEmployer);
}

// Sets an employer account's state: 'verified', 'rejected', or 'suspended'.
// note is the reason the employer sees (required unless verifying: the server
// checks). companyVersion is the employer's companyVersion from the list the
// admin is looking at: the server only verifies the company profile the admin
// actually read. Gives back { employer, hidden }: the employer as it is now (like
// fillEmployer, or null if the server couldn't read it back), and how many of
// their listings were taken down.
// Throws the Error from api() if it didn't work: error.message can be shown,
// error.body.field is 'note' when the note is the problem, and error.status is
// 403 for "you can't review your own account", 404 for "that employer isn't
// there", and 409 for "the company profile changed while you were reading it"
export async function setEmployerStatus(id, status, note = '', companyVersion = 0, account = loggedInId()) {
    const answer = await api('/admin/employers/' + encodeURIComponent(id) + '/status', {
        method: 'POST',
        body: JSON.stringify({
            status: status,
            note: typeof note === 'string' ? note.trim() : '',
            company_version: companyVersion,
        }),
        asUser: account,
    });
    if (!answer || typeof answer !== 'object' || !('hidden' in answer)) {
        throw new Error("Couldn't reach the server. Try again in a minute.");
    }
    return {
        employer: answer.employer ? fillEmployer(answer.employer) : null,
        hidden: Number.isInteger(answer.hidden) ? answer.hidden : 0,
    };
}

// Listings and reports are kept in the page's memory for the current admin.
async function reviewList(path, property, status, account) {
    const answer = await api(path + '?status=' + encodeURIComponent(status), { asUser: account });
    if (!Array.isArray(answer[property])) throw new Error("Couldn't reach the server. Try again in a minute.");
    return answer[property];
}

export function listReviewJobs(status = 'pending', account = loggedInId()) {
    return reviewList('/admin/jobs', 'jobs', status, account);
}

export function listReviewReports(status = 'open', account = loggedInId()) {
    return reviewList('/admin/reports', 'reports', status, account);
}

export function reviewJob(job, action, value, account = loggedInId()) {
    const path = '/admin/jobs/' + encodeURIComponent(job.id);
    if (action === 'delete') return api(path, { method: 'DELETE', asUser: account });
    const fields = action === 'edit' ? { fields: value } : { note: value };
    return api(action === 'edit' ? path : path + '/' + action, {
        method: action === 'edit' ? 'PATCH' : 'POST',
        body: JSON.stringify({ version: job.version, ...fields }),
        asUser: account,
    });
}

export function resolveReviewReport(id, resolution, note, account = loggedInId()) {
    return api('/admin/reports/' + encodeURIComponent(id) + '/resolve', {
        method: 'POST',
        body: JSON.stringify({ resolution, note }),
        asUser: account,
    });
}

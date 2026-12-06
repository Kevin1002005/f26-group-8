// Employer-only listing requests. asUser ties each request to the account
// that opened the page, even if someone signs out before it is sent.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { loggedInId } from '../login-status.js';

const base = '/employer/jobs';
const jobPath = (id) => base + '/' + encodeURIComponent(id);

export const listingStatuses = {
    open: 'Live',
    pending: 'Waiting for review',
    rejected: 'Needs changes',
    draft: 'Draft',
    paused: 'Paused',
    closed: 'Closed',
};

export function canManageListings(status) {
    return status === 'verified' || status === 'awaiting';
}

// A date stored without a time stays on the same calendar day everywhere.
export function listingDate(value) {
    if (!value) return '';
    const date = new Date(value.length === 10 ? value + 'T12:00:00Z' : value);
    return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('en-US', {
        dateStyle: 'medium',
        timeZone: 'America/New_York',
    });
}

export function listingDateToday(date = new Date()) {
    const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: 'America/New_York',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
    }).formatToParts(date);
    return ['year', 'month', 'day'].map((kind) => parts.find((part) => part.type === kind)?.value).join('-');
}

export async function loadEmployerJobs(account) {
    const answer = await api(base, { asUser: account });
    if (!Array.isArray(answer?.jobs)) throw new Error('The server did not return your listings. Try again.');
    return answer;
}

export async function loadEmployerJob(account, id) {
    const answer = await api(jobPath(id), { asUser: account });
    if (!answer?.job?.id) throw new Error('The server did not return this listing. Try again.');
    return answer.job;
}

export async function loadApplyCounts(account) {
    const answer = await api('/employer/apply-presses', { asUser: account });
    if (!Array.isArray(answer?.job_counts)) throw new Error('The server did not return your counts. Try again.');
    return answer;
}

export async function saveEmployerJob(account, job, fields) {
    const version = Number.isInteger(job?.version) ? job.version : undefined;
    const answer = await api(job ? jobPath(job.id) : base, {
        asUser: account,
        method: job ? 'PATCH' : 'POST',
        body: JSON.stringify({ ...fields, version }),
    });
    if (!answer?.job?.id) throw new Error('The server did not confirm the save. Open My listings to check.');
    return answer;
}

export function changeEmployerJob(account, id, action) {
    return api(action === 'delete' ? jobPath(id) : jobPath(id) + '/' + action, {
        asUser: account,
        method: action === 'delete' ? 'DELETE' : 'POST',
    });
}

// The result belongs to one account, address, and attempt. During a retry or
// route change the previous answer stays hidden, and late answers are ignored.
export function useEmployerRead(load, id) {
    const account = loggedInId();
    const [attempt, setAttempt] = useState(0);
    const [result, setResult] = useState(null);
    useEffect(() => {
        let active = true;
        if (account) {
            load(account, id).then(
                (value) => { if (active) setResult({ account, id, attempt, value }); },
                (error) => { if (active) setResult({ account, id, attempt, error }); },
            );
        }
        return () => { active = false; };
    }, [account, id, attempt, load]);

    const current = result?.account === account && result?.id === id && result?.attempt === attempt;
    return {
        account,
        value: current ? result.value : null,
        error: current ? result.error : null,
        loading: !current,
        retry: () => setAttempt((previous) => previous + 1),
    };
}

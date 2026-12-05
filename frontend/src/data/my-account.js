// my-account.js says what KIND of account is logged in: a student, an employer
// (someone who posts positions for an organization), or an admin (the ScoutSearch
// team). It asks the backend's GET /api/auth/me, which knows your role.
// Pages use it to decide what to show: the top bar's links (NavBar.jsx), the
// login guard (RequireLogin.jsx), and the employer pages (pages/employer/).
//
// IMPORTANT: this only decides what the site SHOWS. The backend checks your role
// again on every request (requireRole in backend/src/middleware.ts), so changing
// this in the browser's DevTools can't let anyone do more than their role allows.
//
// This browser keeps a copy of the answer (localStorage, under
// "scoutsearch-account:<your id>"), so the right top bar shows up right away on
// your next visit, even before the server (which can take a minute to wake up)
// answers. Log out deletes it, like every other "scoutsearch-...:<id>" copy
// (forgetAccountCopies in login-status.js).
//
// How to use it in a component:
//   const account = useMyAccount();
//   account.role            'student', 'employer', 'admin', or null (logged out, or not known yet)
//   account.companyName     the organization's name (employers), or ''
//   account.employerStatus  'awaiting' (we're checking it), 'verified', 'rejected',
//                           'suspended', or null (not an employer)
//   account.employerNote    the ScoutSearch team's reason, for 'rejected' or 'suspended' ('' if none)
//   account.verifiedAt      when the team verified the organization (a date as text), or null
//   account.requestedAt     when the account asked to become an employer, or null
//   account.state           'loading' (the server hasn't answered yet this visit),
//                           'ready' (it has), or 'error' (it couldn't be reached)
//   (While loading, role and the rest come from this browser's copy, if there is one.)
//
//   homePageFor(role)                  where each kind of account starts: '/discovery', '/employer', or '/admin'
//   await becomeEmployer(name, agreed) turns this account into an employer account (throws an Error with a message)
//   reloadMyAccount()                  asks the server again (after something changed)

// useSyncExternalStore lets a page redraw when something outside React changes
// (here: the server's answer). useEffect asks the server after the page shows up.
// useState remembers the answer to "did you sign up as an employer?" (below)
import { useEffect, useState, useSyncExternalStore } from 'react';
// api() talks to our backend (api.js)
import { api } from '../api.js';
// accountKey keeps each account's copy apart on a shared computer, and
// loggedInId / useLoggedInId say whose account it is (login-status.js)
import { accountKey, loggedInId, useLoggedInId } from '../login-status.js';
// supabase is our one shared connection (supabase.js). The login it keeps
// remembers what you picked on the Sign up page (see useSignupChoice below)
import { supabase } from '../supabase.js';

// ---------- Where each kind of account starts ----------

// The page each role "lives" on. /home (App.jsx), Log in, and the login guard
// (when you open a page that isn't for your kind of account) send you here.
// (The admin page, /admin, is added with the admin package. Until then an
// admin lands on "Page not found" there)
export function homePageFor(role) {
    if (role === 'employer') return '/employer';
    if (role === 'admin') return '/admin';
    // students, and anything we don't know: Opportunities
    return '/discovery';
}

// An employer's status in a few plain words, for the account menu and the
// small badge on the employer pages. (The banner on the employer pages says
// more, see pages/employer/EmployerLayout.jsx)
export const employerStatusWords = {
    awaiting: 'Being checked',
    verified: 'Verified',
    rejected: 'Needs changes',
    suspended: 'Paused',
};

// ---------- This browser's copy ----------

// The name this browser's copy is saved under (plus the account's id)
const storageKey = 'scoutsearch-account';

// Only these parts of the server's answer are kept in this browser: what the
// pages need to decide what to show. (Not your email or picture: the less this
// browser keeps, the less someone else on a shared computer could find)
function keepOnly(answer) {
    return {
        role: answer.role,
        company_name: answer.company_name ?? null,
        employer_status: answer.employer_status ?? null,
        employer_note: answer.employer_note ?? null,
        verified_at: answer.verified_at ?? null,
        employer_requested_at: answer.employer_requested_at ?? null,
    };
}

// This browser's copy for an account, or null. try/catch: storage can be turned off
function readCopy(account) {
    try {
        const row = JSON.parse(localStorage.getItem(accountKey(storageKey, account)));
        return row && typeof row === 'object' && typeof row.role === 'string' ? row : null;
    } catch {
        return null;
    }
}
function keepCopy(account, row) {
    try {
        localStorage.setItem(accountKey(storageKey, account), JSON.stringify(row));
    } catch {
        // Storage is off: the server still knows, we just ask again next visit
    }
}

// ---------- What we know right now ----------

// For the logged-in account:
//   row    keepOnly() of the server's answer, or this browser's copy of it, or null
//   state  "loading", "ready", or "error"
let current = { account: null, row: null, state: 'ready' };
const listeners = new Set();
function update(next) {
    current = next;
    for (const listener of listeners) listener();
}
// The account's starting point: this browser's copy, until the server answers.
// Logged out (account is null): nothing to ask, so it's "ready" with no role
function snapshotFor(account) {
    if (current.account !== account) {
        current = { account: account, row: account ? readCopy(account) : null, state: account ? 'loading' : 'ready' };
    }
    return current;
}

// The account being asked about right now, so two pages don't ask twice at once
let asking = null;
// Asks the server who this account is
function askServer(account) {
    if (!account || asking === account) return;
    asking = account;
    api('/auth/me', { asUser: account })
        .then((answer) => {
            // Our backend always answers with a role. Anything else didn't come
            // from it (a web page, an old server), so it counts as no answer
            if (typeof answer?.role !== 'string') throw new Error('Not an answer from our backend');
            // An answer about a different account: same thing
            if (answer.id && answer.id !== account) throw new Error('Not this account');
            // Logged out (or someone else logged in) while it was on its way:
            // keep nothing, or Log out's cleanup would be undone
            if (loggedInId() !== account) return;
            const row = keepOnly(answer);
            keepCopy(account, row);
            update({ account: account, row: row, state: 'ready' });
        })
        .catch(() => {
            // Couldn't reach it (or it said no): keep this browser's copy, if any.
            // If this visit already had an answer, keep using it as it is
            if (current.account === account && current.state !== 'ready') update({ ...current, state: 'error' });
        })
        .finally(() => {
            asking = null;
        });
}

// Asks the server again, without hiding what's on screen meanwhile: the old
// answer stays until the new one arrives. The employer pages run this each time
// they open, so an employer sees a change of status (like "verified") right away
export function reloadMyAccount() {
    askServer(loggedInId());
}

function subscribe(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

// The React "hook" pages use (see the top of this file)
export function useMyAccount() {
    const account = useLoggedInId();
    const snapshot = useSyncExternalStore(subscribe, () => snapshotFor(account));

    // Ask the server once per visit (and again if it couldn't be reached last time)
    useEffect(() => {
        if (account && snapshotFor(account).state !== 'ready') askServer(account);
    }, [account]);

    const row = snapshot.row;
    const role = row?.role ?? null;
    return {
        role: role,
        companyName: row?.company_name ?? '',
        // An employer from before statuses existed counts as "being checked"
        employerStatus: row?.employer_status ?? (role === 'employer' ? 'awaiting' : null),
        employerNote: row?.employer_note ?? '',
        verifiedAt: row?.verified_at ?? null,
        requestedAt: row?.employer_requested_at ?? null,
        state: snapshot.state,
    };
}

// ---------- Becoming an employer ----------

// Turns the logged-in account into an employer account for the organization
// called companyName (POST /api/auth/employer-request). agreed is the required
// checkbox on the setup page ("I'm 18 or older, ..."): the server says no without it.
// Gives back the new profile, or throws an Error from api(): error.message can be
// shown on the page, error.status is the number (400 a box is wrong, 409 this
// account can't become one, 429 asked too often), and error.body.field says
// which box was wrong ('company_name' or 'agree'), when the server says.
// account is whose (the one logged in now, unless you pass one), like profile.js
export async function becomeEmployer(companyName, agreed, account = loggedInId()) {
    const answer = await api('/auth/employer-request', {
        method: 'POST',
        body: JSON.stringify({ company_name: companyName, agree: agreed === true }),
        asUser: account,
    });
    // A changed account always comes back
    if (!answer?.profile || typeof answer.profile !== 'object' || typeof answer.profile.role !== 'string') {
        throw new Error("Couldn't reach the server. Try again in a minute.");
    }
    // Remember the new role right away, so the top bar and the login guard
    // change without waiting for another /auth/me. (Only if that account is
    // still the one logged in, the same check as askServer)
    if (loggedInId() === account) {
        const row = keepOnly({ ...(current.account === account ? current.row : null), ...answer.profile });
        keepCopy(account, row);
        update({ account: account, row: row, state: 'ready' });
    }
    return answer.profile;
}

// ---------- What you picked on the Sign up page ----------

// Sign up asks "Who are you signing up as?". Picking Employer saves
// signup_as: 'employer' with the login (Supabase calls this user_metadata), so
// the choice is still there after the "confirm your email" link, or if you
// leave before finishing the employer setup and log in again later.
// It's only a hint for where to send you: becoming an employer still goes
// through the setup page and the server.

// The choice for the logged-in account: 'employer', 'student', or null while
// it's still being read (it takes a moment). Logged out: 'student'
export function useSignupChoice() {
    const account = useLoggedInId();
    // { account, value }: whose answer it is, so a different login never uses it
    const [choice, setChoice] = useState({ account: null, value: null });

    useEffect(() => {
        if (!account || !supabase) return;
        // "active" turns false if the page goes away (or the login changes)
        // before Supabase answers
        let active = true;
        supabase.auth.getSession().then(({ data }) => {
            if (!active) return;
            const user = data.session?.user;
            const picked = user?.id === account && user.user_metadata?.signup_as === 'employer';
            setChoice({ account: account, value: picked ? 'employer' : 'student' });
        }).catch(() => {
            // Can't read the login: treat it as a student sign-up (the usual kind)
            if (active) setChoice({ account: account, value: 'student' });
        });
        return () => {
            active = false;
        };
    }, [account]);

    if (!account || !supabase) return 'student';
    return choice.account === account ? choice.value : null;
}

// Saves what you picked with your login ('employer' or 'student'), if it isn't
// saved already. Log in runs it for Google sign-ups that picked Employer (Google
// doesn't carry the choice), and the setup page runs it with 'student' when you
// picked Employer by mistake. It never throws: it gives back true if the choice
// is saved (or already was), false if it couldn't be saved (no internet)
export async function rememberSignupChoice(value) {
    if (!supabase) return false;
    try {
        const { data } = await supabase.auth.getSession();
        const user = data.session?.user;
        if (!user) return false;
        const saved = user.user_metadata?.signup_as === 'employer' ? 'employer' : 'student';
        if (saved === value) return true;
        // updateUser saves it with the login (Supabase's user_metadata)
        const { error } = await supabase.auth.updateUser({ data: { signup_as: value } });
        return !error;
    } catch {
        // Couldn't save it
        return false;
    }
}

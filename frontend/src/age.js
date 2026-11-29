// age.js checks that someone is 18 or older, from the date of birth they type (on Sign up, and on
// the one-time "Confirm your age" page, pages/ConfirmAge.jsx), and remembers that they did.
//
// Why: ScoutSearch is for people 18 and older (decided 2026-11-28). Google's Gemini AI, which the
// site uses to find and read job posts, may only be used by sites for adults: its terms say it
// can't be part of a site "likely to be accessed by individuals under the age of 18".
//
// What's kept: only that they confirmed they're 18 or older, and when (adult_confirmed_at, saved
// with their Supabase login). Never the birthday itself: the check happens right here, in the
// browser, and the date is thrown away. (It's what the person says: like every site that asks,
// we can't prove it. The Terms of Service say you must be 18)

// supabase is our one shared connection (supabase.js). It's null when .env.local is missing
import { supabase } from './supabase.js';

// The youngest age that can use ScoutSearch
export const youngestAge = 18;

// How old someone born on dob is today, or null if dob isn't a real date. dob is "YYYY-MM-DD",
// which is what a date box (<input type="date">) gives. null too for a date in the future or
// before 1900 (a typo)
export function ageOn(dob, today = new Date()) {
    const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob ?? '');
    if (!parts) return null;
    const year = Number(parts[1]);
    const month = Number(parts[2]);
    const day = Number(parts[3]);
    // A real date: new Date(2026, 1, 31) quietly rolls over to March 3, so check it didn't
    // (months count from 0 in JavaScript, so February is 1)
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    if (year < 1900 || date > today) return null;
    // the years between, minus one if they haven't had their birthday yet this year
    let age = today.getFullYear() - year;
    const thisMonth = today.getMonth() + 1;
    if (thisMonth < month || (thisMonth === month && today.getDate() < day)) age--;
    return age;
}

// True if this Supabase user has confirmed they're 18 or older (on Sign up, or the one-time page)
export function confirmedAdult(user) {
    return typeof user?.user_metadata?.adult_confirmed_at === 'string';
}

// ---------- remembered per account, in this browser ----------
// Supabase can take a moment to say who's logged in (up to about 30 seconds when the login
// needs renewing and the internet is slow or down). An account that has confirmed already
// shouldn't wait for that on every page, so this browser remembers "yes" for that account id
// (scoutsearch-adult:<id>). Log out deletes it with the account's other copies
// (forgetAccountCopies in login-status.js). It only saves waiting: Supabase's answer still wins
const rememberedKey = (id) => 'scoutsearch-adult:' + id;

// True if this browser remembers that account id confirmed it's 18 or older
export function rememberedAdult(id) {
    if (!id) return false;
    try {
        return localStorage.getItem(rememberedKey(id)) === 'yes';
    } catch {
        return false;
    }
}

// Remembers it (use-current-user.js runs this once Supabase says the login has the mark)
export function rememberAdult(id) {
    try {
        localStorage.setItem(rememberedKey(id), 'yes');
    } catch {
        // the browser blocks storage: pages just wait for Supabase instead
    }
}

// What Sign up saves with a new account, once the date of birth said 18 or older
export function adultMark() {
    return { adult_confirmed_at: new Date().toISOString() };
}

// Saves "confirmed 18 or older, now" on the logged-in account (never the birthday). Then it asks
// for a fresh login token, so the backend sees it right away (the AI features check it).
// Throws if it can't be saved
export async function markConfirmedAdult() {
    const { error } = await supabase.auth.updateUser({ data: adultMark() });
    if (error) throw error;
    await renewLogin();
}

// Asks Supabase for a fresh login token. The token is what the backend reads, and it only
// learns "confirmed 18 or older" from a token made after that was saved. If this fails (say,
// the internet drops for a second), it tries once more. If that fails too, nothing breaks: the
// mark is saved, the token renews itself within the hour, and "Search the web" (Discovery.jsx)
// calls this again if the backend says no
export async function renewLogin() {
    if (!supabase) return;
    for (let tries = 0; tries < 2; tries++) {
        // refreshSession hands back { error } instead of throwing
        const { error } = await supabase.auth.refreshSession();
        if (!error) return;
    }
}

// ---------- "under 18" stays said ----------
// When a date of birth says someone is under 18, Sign up and the Confirm your age page say
// ScoutSearch is for people 18 and older, and don't just ask again: changing the year to get in
// shouldn't be one click away. This tab remembers only that ("yes"), never the date, until the
// tab is closed (sessionStorage). The Cookie Policy lists it (data/legal.js, browserStorage)
const refusedKey = 'scoutsearch-age-refused';

// True if this tab was already told ScoutSearch is for people 18 and older
export function ageRefusedHere() {
    try {
        return sessionStorage.getItem(refusedKey) === 'yes';
    } catch {
        // the browser blocks storage: then nothing is remembered
        return false;
    }
}

// Remembers (for this tab) that a date of birth said under 18
export function rememberAgeRefused() {
    try {
        sessionStorage.setItem(refusedKey, 'yes');
    } catch {
        // the browser blocks storage: the page still says it, it just isn't remembered
    }
}

// EmployerLayout.jsx is the frame around every employer page (yoursite.com/employer/...).
// App.jsx puts each employer page inside it, so they all share:
//   - the top bar (NavBar)
//   - a section menu for the Overview, My listings, Post an opportunity,
//     Applicants, Company profile, and Account settings
//   - the status banner from GET /api/auth/me
//   - the page for this address (App.jsx supplies it through useOutlet)
// Landmarks (WCAG): the top bar and the section menu are each a <nav>, and only
// the banner and the page are inside <main>, so "jump to main" skips the menus.
// Only employer accounts get here (RequireLogin.jsx), and the backend checks again.
// The styles for these pages are in index.css, under "Employer pages: the frame"
// and "Employer pages: status banner".

// useEffect asks the server for the newest status each time an employer page
// opens, and remembers that "You're verified" was shown. useState remembers
// things from when the page opened (see StatusBanner)
import { useEffect, useState } from 'react';
// Link and NavLink go to other pages of our site (NavLink also knows when its
// page is the one you're on, and adds aria-current="page"). useOutlet gives the
// page inside this frame
// (useOutlet can also hand the page inside some extra facts: see headingDescribedBy below)
import { Link, NavLink, useOutlet } from 'react-router';
// NavBar is the bar across the top of the page (components/NavBar.jsx)
import NavBar from '../../components/NavBar.jsx';
// The account's role and employer status (data/my-account.js)
import { reloadMyAccount, useMyAccount } from '../../data/my-account.js';
// The ScoutSearch team's contact email, or '' (data/employer-company.js)
import { teamEmail } from '../../data/employer-company.js';
// accountKey and loggedInId keep "You're verified was shown" per account (login-status.js)
import { accountKey, loggedInId } from '../../login-status.js';

// ---------- The section menu ----------
// One item per section. "end" means "only the current page when the address is
// exactly this", so Overview isn't marked while you're on Company profile
const sections = [
    { to: '/employer', label: 'Overview', end: true },
    { to: '/employer/listings', label: 'My listings', end: false },
    { to: '/employer/post', label: 'Post an opportunity', end: true },
    { to: '/employer/applicants', label: 'Applicants', end: true },
    { to: '/employer/company', label: 'Company profile', end: false },
    // The Settings page (password, light or dark, your data) is the same for everyone
    { to: '/settings', label: 'Account settings', end: false },
];

// ---------- Small helpers ----------

// "Dec 5" from a date like "2026-12-05T15:04:05Z" (plus the year if it isn't
// this year). '' if it isn't a date
function shortDate(text) {
    const time = Date.parse(text ?? '');
    if (Number.isNaN(time)) return '';
    const date = new Date(time);
    const sameYear = date.getFullYear() === new Date().getFullYear();
    return date.toLocaleDateString('en-US', sameYear ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });
}

// "You're verified" shows once, in big, then turns into a small badge. This
// browser remembers that it was shown, per account (cleared at Log out, like
// the other "scoutsearch-...:<id>" items, so it can show once more after the
// next login, but only within a month of being verified: see bigVerifiedBanner)
const verifiedSeenKey = 'scoutsearch-employer-verified-seen';
function verifiedWasShown(account) {
    try {
        return localStorage.getItem(accountKey(verifiedSeenKey, account)) === 'yes';
    } catch {
        // Storage is off: show it (it's only a nice message)
        return false;
    }
}
function rememberVerifiedShown(account) {
    try {
        localStorage.setItem(accountKey(verifiedSeenKey, account), 'yes');
    } catch {
        // Storage is off: nothing to remember it in
    }
}
// True if the big "You're verified" should show: the organization is verified,
// it wasn't shown in this browser yet, and the team verified it in the last 30
// days (or the server didn't say when)
function bigVerifiedBanner(status, verifiedAt, shownBefore) {
    if (status !== 'verified' || shownBefore) return false;
    const time = Date.parse(verifiedAt ?? '');
    // 30 days in milliseconds
    return Number.isNaN(time) || Date.now() - time < 30 * 24 * 60 * 60 * 1000;
}

// The ids of the banner's sentences that every page's <h1> points at with
// aria-describedby, or undefined. Only for "not verified" and "paused": the
// reason, and what it means, are things you have to know before anything else.
// Why: on each new page, App.jsx (PageChange) puts the focus on the page's
// <h1>, and screen readers carry on reading from there. The banner is ABOVE
// the <h1>, so without this its reason would be skipped. Screen readers read a
// focused element's description right after its name, so they say "Getting
// started, heading. We couldn't verify ... Our team said: ...".
// (The other way would be to put the banner after the <h1>. But the banner sits
// in this frame and each page draws its own <h1>, so every page would have to
// draw the banner itself, or CSS would show it somewhere other than where it's
// read, and the eyes, the Tab key, and screen readers would go in different
// orders: WCAG 1.3.2 and 2.4.3)
// The ids are on the sentences in StatusBanner below
function bannerDescriptionIds(account) {
    if (account.employerStatus === 'rejected') {
        return 'employer-banner-title employer-banner-reason employer-banner-next';
    }
    if (account.employerStatus === 'suspended') {
        // The team's note only has an id when there is one
        return 'employer-banner-title employer-banner-reason' + (account.employerNote ? ' employer-banner-note' : '');
    }
    return undefined;
}

// ---------- Pieces of the page ----------

// The small pictures in the banner. Each one sits next to words that say the
// same thing (never color alone, WCAG), so screen readers skip it (aria-hidden).
// currentColor draws it in the banner's text color
function BannerIcon(props) {
    return (
        <svg className="employer-banner-icon" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {/* a clock: being checked */}
            {props.kind === 'awaiting' && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                </>
            )}
            {/* a check mark in a circle: verified */}
            {props.kind === 'verified' && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M8 12.5l2.5 2.5L16 9.5" />
                </>
            )}
            {/* an exclamation mark in a circle: not verified */}
            {props.kind === 'rejected' && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7.5v5.5M12 16.5h.01" />
                </>
            )}
            {/* two bars: paused */}
            {props.kind === 'suspended' && (
                <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M10 9v6M14 9v6" />
                </>
            )}
        </svg>
    );
}

// "Questions? Email the ScoutSearch team at ...". Only when legal.js has the
// team's email (it's empty until the team picks an inbox): no email, no line
function TeamContact() {
    if (!teamEmail) return null;
    return (
        <p className="employer-banner-text">
            Questions? Email the ScoutSearch team at{' '}
            <a className="employer-banner-link" href={'mailto:' + teamEmail}>{teamEmail}</a>.
        </p>
    );
}

// The status banner at the top of every employer page. props.account is useMyAccount()
function StatusBanner(props) {
    const account = props.account;
    const status = account.employerStatus;
    const company = account.companyName || 'your organization';

    // Was "You're verified" shown in this browser before this page opened?
    // (useState with a function only reads it once, when the page opens, so the
    // big banner stays for this whole page even after it's remembered below)
    const [shownBefore] = useState(() => verifiedWasShown(loggedInId()));
    const showBigVerified = bigVerifiedBanner(status, account.verifiedAt, shownBefore);
    // Once it's on screen, remember it, so the next page shows the small badge
    useEffect(() => {
        if (showBigVerified) rememberVerifiedShown(loggedInId());
    }, [showBigVerified]);

    // ----- Verified, after the first time: a small badge -----
    if (status === 'verified' && !showBigVerified) {
        return (
            <p className="employer-verified-badge">
                <BannerIcon kind="verified" />
                Verified employer
            </p>
        );
    }

    // ----- Verified, the first time -----
    if (status === 'verified') {
        return (
            <section className="employer-banner employer-banner-verified" aria-labelledby="employer-banner-title">
                <BannerIcon kind="verified" />
                <div className="employer-banner-words">
                    <p id="employer-banner-title" className="employer-banner-title">You're verified</p>
                    <p className="employer-banner-text">
                        Our team checked {company}. Students see "Verified employer" next to your listings. Each
                        listing still gets a quick check before students see it.
                    </p>
                </div>
            </section>
        );
    }

    // ----- Not verified: the reason, and how to ask again -----
    if (status === 'rejected') {
        return (
            <section className="employer-banner employer-banner-problem" aria-labelledby="employer-banner-title">
                <BannerIcon kind="rejected" />
                <div className="employer-banner-words">
                    {/* The ids: the page's <h1> points at these sentences (see bannerDescriptionIds) */}
                    <p id="employer-banner-title" className="employer-banner-title">We couldn't verify {company}</p>
                    <p id="employer-banner-reason" className="employer-banner-text">
                        {account.employerNote
                            ? 'Our team said: ' + account.employerNote
                            : "Our team couldn't confirm your organization from your company profile."}
                    </p>
                    <p id="employer-banner-next" className="employer-banner-text">Fix your company profile and ask again (once a day at most).</p>
                    <div className="employer-banner-actions">
                        <Link to="/employer/company" className="employer-banner-button">Fix your company profile</Link>
                        <Link to="/employer/setup" className="employer-banner-button">Ask us to check again</Link>
                    </div>
                    <TeamContact />
                </div>
            </section>
        );
    }

    // ----- Paused by the team: read-only -----
    if (status === 'suspended') {
        return (
            <section className="employer-banner employer-banner-problem" aria-labelledby="employer-banner-title">
                <BannerIcon kind="suspended" />
                <div className="employer-banner-words">
                    {/* The ids: the page's <h1> points at these sentences (see bannerDescriptionIds) */}
                    <p id="employer-banner-title" className="employer-banner-title">ScoutSearch paused your account</p>
                    <p id="employer-banner-reason" className="employer-banner-text">
                        Your listings are hidden from students, and you can't make changes for now.
                    </p>
                    {account.employerNote && (
                        <p id="employer-banner-note" className="employer-banner-text">Our team said: {account.employerNote}</p>
                    )}
                    <TeamContact />
                </div>
            </section>
        );
    }

    // ----- Being checked (also an employer from before statuses existed) -----
    const since = shortDate(account.requestedAt);
    return (
        <section className="employer-banner employer-banner-waiting" aria-labelledby="employer-banner-title">
            <BannerIcon kind="awaiting" />
            <div className="employer-banner-words">
                <p id="employer-banner-title" className="employer-banner-title">We're checking {company}</p>
                <p className="employer-banner-text">
                    {since ? 'Since ' + since + '. ' : ''}It usually takes 2 school days. We check that your
                    organization is real, using the website on your company profile, and that you can post for it.
                    You can save drafts and send listings for review. Students see a listing after both checks.
                </p>
                <TeamContact />
            </div>
        </section>
    );
}

// EmployerLayout is the whole frame. It puts the pieces above together
function EmployerLayout() {
    const account = useMyAccount();
    // The banner's sentences the page's <h1> points at, or undefined (see bannerDescriptionIds)
    const headingDescribedBy = bannerDescriptionIds(account);
    // The page inside this frame (Overview, Company profile, ...).
    // What's passed in { } reaches that page through useOutletContext()
    // (CompanyProfile.jsx reads headingDescribedBy for its <h1>)
    const outlet = useOutlet({ account, headingDescribedBy });

    // Each time an employer page opens, ask the server for the newest status, so
    // a change (like "verified") shows up without logging in again. What's on
    // screen stays until the answer arrives
    useEffect(() => {
        reloadMyAccount();
    }, []);

    // The status when this page opened. If it changes while you're here (the
    // answer above says something new), the hidden line below tells screen
    // readers, since the banner itself isn't read out by itself (WCAG)
    const [statusAtStart] = useState(account.employerStatus);
    const statusChanged = account.employerStatus !== statusAtStart;
    const company = account.companyName || 'your organization';
    const changeWords = {
        awaiting: "We're checking " + company + '.',
        verified: 'Good news: ScoutSearch verified ' + company + '.',
        rejected: "ScoutSearch couldn't verify " + company + '. The reason is at the top of the page.',
        suspended: 'ScoutSearch paused your account.',
    };

    return (
        <>
            <NavBar />
            {/* A plain box around the menu and the page. (The <main> is the right
                side only, below: the menu is navigation, not the page's main part) */}
            <div className="employer-page">
                <div className="employer-layout">
                    {/* The section menu. <nav> with a name, so screen readers can
                        jump to it and tell it apart from the top bar (WCAG).
                        It's outside <main>, so "jump to main" goes straight to the
                        banner and the page.
                        NavLink adds aria-current="page" to the section you're on,
                        which index.css marks with a bar and bold words */}
                    <nav className="employer-menu" aria-label="Employer sections">
                        <ul className="employer-menu-list">
                            {sections.map((section) => (
                                <li key={section.to}>
                                    <NavLink to={section.to} end={section.end} className="employer-menu-link">
                                        {section.label}
                                    </NavLink>
                                </li>
                            ))}
                        </ul>
                    </nav>

                    {/* The right side: the banner, then the page. It's the page's
                        <main> (WCAG: one per page, around what the page is about) */}
                    <main className="employer-content">
                        <StatusBanner account={account} />
                        {/* Hidden on screen; screen readers read it out when the status
                            changes while you're here (role="status", WCAG) */}
                        <p role="status" className="sr-only">
                            {statusChanged ? changeWords[account.employerStatus] ?? '' : ''}
                        </p>
                        {outlet}
                    </main>
                </div>
            </div>
        </>
    );
}

// "export default" lets other files import EmployerLayout (App.jsx does this).
export default EmployerLayout;

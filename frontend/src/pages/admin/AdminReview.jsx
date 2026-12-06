// AdminReview.jsx is the admin page (yoursite.com/admin), for the ScoutSearch team.
// The Companies, Listings, and Reports links open the three moderation queues.
// For each company it shows what the employer filled in, how many listings they
// have, and "flags": things the backend noticed that an admin should check by
// hand (a flag is never a "no" by itself). The admin can:
//   Verify    the organization is real. It opens no listing: each one still
//             needs approving. For a rejected or suspended account, Verify is
//             how it's restored (and that reopens nothing either)
//   Reject    "needs changes", with a reason the employer sees (required)
//   Suspend   stops the account and takes down every listing, with a reason
//             (required), after a confirm step that says so
// and "Email this employer" opens the admin's own email app with a short email
// to the employer's login email.
// Only admin accounts get here (RequireLogin.jsx in App.jsx), and the backend
// checks again on every request (backend/src/admin.ts). Everything an employer
// typed is shown as plain text: React writes it out as words, never as HTML or
// links (so a company "About" with <script> in it is just shown as those letters).
// The data comes from data/admin.js. The styles are in index.css, under "Admin page".

// useState remembers the list and messages. useEffect loads the list (and moves
// the keyboard focus). useRef keeps the boxes and buttons, so the code can focus them
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
// NavBar is the bar across the top of the page (components/NavBar.jsx)
import NavBar from '../../components/NavBar.jsx';
// Loading and changing employer accounts, and the words for each state (data/admin.js)
import { employerStatuses, jobStatusWords, listEmployers, mostNoteLetters, setEmployerStatus } from '../../data/admin.js';
// The size choices' words, and a website's short name ("bakery.com") (data/employer-company.js)
import { companySizes, websiteName } from '../../data/employer-company.js';
// Whose account it is, read before waiting for the server (login-status.js)
import { loggedInId } from '../../login-status.js';
import AdminQueues from './AdminQueues.jsx';

// ---------- Words ----------

// 'awaiting' -> 'Waiting for review', and so on (data/admin.js has the list)
const statusWords = Object.fromEntries(employerStatuses.map((status) => [status.value, status.label]));

// What the list says when nobody is in it, for each choice of the filter
const emptyWords = {
    awaiting: 'No companies are waiting for review.',
    verified: 'No verified companies yet.',
    rejected: 'No companies are marked as needing changes.',
    suspended: 'No companies are suspended.',
    '': 'No employer accounts yet.',
};

// "3 companies waiting for review." for the line above the list
function countWords(count, filter) {
    if (count === 0) return emptyWords[filter] ?? '';
    const companies = count === 1 ? '1 company' : count + ' companies';
    const which = {
        awaiting: 'waiting for review',
        verified: 'verified',
        rejected: 'marked as needing changes',
        suspended: 'suspended',
        '': 'in all',
    };
    return companies + ' ' + (which[filter] ?? '') + '.';
}

// "Dec 5, 2026" from a date like "2026-12-05T15:04:05Z". '' if it isn't a date
function longDate(text) {
    const time = Date.parse(text || '');
    if (Number.isNaN(time)) return '';
    return new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

// A date on the page: <time> lets browsers and screen readers know it's a date
function DateText(props) {
    const words = longDate(props.value);
    if (!words) return props.empty ?? 'Unknown';
    return <time dateTime={props.value}>{words}</time>;
}

// The website as a link, only if it really is an https:// address (the database
// already only allows those; this checks again, so nothing like "javascript:" can
// ever become a link). '' if it isn't one
function safeWebsite(website) {
    try {
        const address = new URL(website);
        return address.protocol === 'https:' ? address.href : '';
    } catch {
        return '';
    }
}

// The "Email this employer" link: a mailto: address that opens the admin's own
// email app with the employer's login email, a subject, and a short start of an
// email filled in. Every part is written the safe way for a web address
// (encodeURIComponent), so a company name can't add anything to it.
// \r\n is a line break in an email
function emailLink(employer) {
    const at = employer.loginEmail.lastIndexOf('@');
    const address = encodeURIComponent(employer.loginEmail.slice(0, at)) + '@' + encodeURIComponent(employer.loginEmail.slice(at + 1));
    const company = employer.companyName || 'your organization';
    const greeting = employer.company.contact_name ? 'Hi ' + employer.company.contact_name + ',' : 'Hi,';
    const subject = 'Your ScoutSearch employer account (' + company + ')';
    const body = greeting + '\r\n\r\nI\'m writing from the ScoutSearch team about the employer account for ' + company + '.\r\n\r\n\r\n\r\nThanks,\r\nThe ScoutSearch team';
    return 'mailto:' + address + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(body);
}

// What the message at the top says after an action worked.
// before is the company as the card showed it; answer is { employer, hidden }
function doneWords(status, before, answer) {
    const name = answer.employer?.companyName || before.companyName || 'the company';
    const takenDown = answer.hidden === 1 ? '1 listing taken down.' : answer.hidden + ' listings taken down.';
    if (status === 'verified') {
        return before.status === 'awaiting'
            ? 'Verified ' + name + '. Their listings still need approving one by one.'
            : 'Verified ' + name + ' again. Nothing was reopened: their listings still need approving one by one.';
    }
    if (status === 'suspended') {
        return 'Suspended ' + name + '. ' + (answer.hidden === 0 ? 'They had no listings to take down.' : takenDown);
    }
    return 'Marked ' + name + ' as needing changes. ' + (answer.hidden === 0 ? 'No listings were taken down.' : takenDown);
}

// One fact in a company's list: its name (dt) and what it is (dd).
// props.wide: a long one (an email, a link, About) that gets a whole row
function Fact(props) {
    return (
        <div className={'admin-fact' + (props.wide ? ' admin-fact-wide' : '')}>
            <dt className="admin-fact-name">{props.name}</dt>
            <dd className="admin-fact-value">{props.children}</dd>
        </div>
    );
}

// ---------- One company ----------
// props.employer: one employer (see data/admin.js)
// props.onDone(words): an action worked (the page shows the words and reloads the list)
// props.onReload(): the list is out of date (the employer isn't there anymore, or
// changed their company profile): the page loads it again
function CompanyCard(props) {
    const employer = props.employer;
    // Which reason box is open: null (none), 'rejected', or 'suspended'
    const [action, setAction] = useState(null);
    // What's typed in the reason box, and its red message
    const [note, setNote] = useState('');
    const [noteError, setNoteError] = useState('');
    // The action being sent right now ('verified', ...), so nothing is pressed twice
    const [busy, setBusy] = useState(null);
    // Why an action didn't work (anything but the reason box)
    const [cardError, setCardError] = useState('');
    // The reason box, and the buttons that open it (the focus goes back there on Cancel)
    const noteRef = useRef(null);
    const rejectRef = useRef(null);
    const suspendRef = useRef(null);

    // When a reason box opens, the keyboard focus goes into it (WCAG)
    useEffect(() => {
        if (action) noteRef.current?.focus();
    }, [action]);

    // ids on this card (the employer's id keeps them different from other cards')
    const base = 'admin-company-' + employer.id;
    const noteId = base + '-note';
    const name = employer.companyName || 'This company';
    const domain = websiteName(employer.company.website);
    const link = safeWebsite(employer.company.website);
    const size = companySizes.find((choice) => choice.value === employer.company.company_size);
    const totalListings = Object.values(employer.jobCounts).reduce((sum, count) => sum + count, 0);
    // Verify is how a rejected or suspended account is restored
    const restoring = employer.status === 'rejected' || employer.status === 'suspended';

    // Sends one action. noteText is the reason ('' when verifying)
    async function act(status, noteText) {
        if (busy) return;
        setBusy(status);
        setCardError('');
        // whose: read now, before waiting for the server
        const account = loggedInId();
        try {
            // companyVersion: the version of the company profile this card shows.
            // The server only verifies that exact version (if the employer changed
            // it meanwhile, the answer is 409, below)
            const answer = await setEmployerStatus(employer.id, status, noteText, employer.companyVersion, account);
            setAction(null);
            setNote('');
            setNoteError('');
            props.onDone(doneWords(status, employer, answer));
        } catch (error) {
            if (error.body?.field === 'note' && action) {
                // The server didn't accept the reason: say why under the box
                setNoteError(error.message);
                noteRef.current?.focus();
            } else if (error.status === 404) {
                setCardError("Couldn't change it: this employer account isn't there anymore. The list was reloaded.");
                props.onReload();
            } else if (error.status === 409) {
                // The employer changed their company profile while the admin was
                // reading it: nothing was changed. The list reloads, so this card
                // shows the new version (and this message stays on it). The page
                // reloads by itself, so it says that instead of the server's "Reload"
                setCardError("Not verified: this company's profile changed while you were reading it. The list now shows the new version, so check it again.");
                props.onReload();
            } else {
                setCardError("Couldn't change it: " + error.message);
            }
        }
        setBusy(null);
    }

    // Opens a reason box (Reject or Suspend)
    function open(which) {
        setAction(which);
        setNoteError('');
        setCardError('');
    }

    // Cancel: closes the box, and puts the focus back on the button that opened it
    function cancel() {
        const opener = action === 'suspended' ? suspendRef : rejectRef;
        setAction(null);
        setNote('');
        setNoteError('');
        opener.current?.focus();
    }

    // "Mark as needing changes" / "Suspend and take down every listing"
    function submitReason(event) {
        // Normally sending a form reloads the whole page. This stops that
        event.preventDefault();
        if (busy) return;
        const text = note.trim();
        // The same checks as the server, so the message comes right away
        let problem = '';
        if (text === '') problem = 'Write a reason: the employer sees it, so say what to fix.';
        else if (Array.from(text).length > mostNoteLetters) problem = `Use ${mostNoteLetters} letters or fewer.`;
        if (problem) {
            setNoteError(problem);
            // the first (and only) box with a problem gets the focus, so its message is read (WCAG)
            noteRef.current?.focus();
            return;
        }
        act(action, text);
    }

    return (
        // <article> with the company's name as its title, so screen readers can
        // jump from company to company (WCAG)
        <article className="admin-company" aria-labelledby={base + '-name'}>
            <div className="admin-company-top">
                <h3 id={base + '-name'} className="admin-company-name">{name}</h3>
                {/* The state in words (the color is extra, never the only clue, WCAG) */}
                <p className={'admin-status admin-status-' + (employer.status || 'unknown')}>
                    <span className="sr-only">Status: </span>
                    {statusWords[employer.status] ?? 'Unknown'}
                </p>
            </div>
            <p className="admin-company-dates">
                Asked <DateText value={employer.requestedAt} />
                {employer.reviewedAt && (
                    <> · Last decision <DateText value={employer.reviewedAt} /></>
                )}
            </p>

            {/* The flags: what to check by hand */}
            {employer.flags.length > 0 ? (
                <div className="admin-flags">
                    <h4 id={base + '-flags'} className="admin-flags-title">Check by hand</h4>
                    <ul className="admin-flags-list" aria-labelledby={base + '-flags'}>
                        {employer.flags.map((flag) => (
                            <li key={flag} className="admin-flag">{flag}</li>
                        ))}
                    </ul>
                </div>
            ) : (
                <p className="admin-no-flags">Nothing flagged. Still look at their website before verifying.</p>
            )}

            {/* Everything they filled in. A <dl> (description list) pairs each
                name with its value, and screen readers read them together */}
            <dl className="admin-facts">
                <Fact name={<>Login email <span className="admin-tag admin-tag-checked">Confirmed</span></>} wide>
                    {employer.loginEmail || 'None'}
                </Fact>
                <Fact name={<>Business email <span className="admin-tag admin-tag-unchecked">Not checked</span></>} wide>
                    {employer.company.business_email || 'None given'}
                </Fact>
                <Fact name="Website" wide>
                    {employer.company.website ? (
                        <>
                            {domain && <span className="admin-website-name">{domain}</span>}
                            {/* A normal link, opening in a new tab. rel="noopener noreferrer"
                                stops the other site from seeing or controlling this page */}
                            {link ? (
                                <a className="admin-link" href={link} target="_blank" rel="noopener noreferrer">
                                    {link}
                                    <span className="sr-only"> (opens in a new tab)</span>
                                </a>
                            ) : (
                                <span className="admin-website-text">{employer.company.website}</span>
                            )}
                        </>
                    ) : (
                        'None yet'
                    )}
                </Fact>
                <Fact name="About" wide>
                    {employer.company.description ? (
                        <span className="admin-about">{employer.company.description}</span>
                    ) : (
                        'Not filled in'
                    )}
                </Fact>
                <Fact name="Headquarters">{employer.company.headquarters || 'Not filled in'}</Fact>
                <Fact name="Industry">{employer.company.industry || 'Not filled in'}</Fact>
                <Fact name="Size">{size ? size.label : 'Not filled in'}</Fact>
                <Fact name="Contact name">{employer.company.contact_name || 'Not filled in'}</Fact>
                <Fact name="Contact phone">{employer.company.contact_phone || 'None given'}</Fact>
                <Fact name="Ticked the 18+ and rules box">
                    <DateText value={employer.company.attested_at} empty="Never" />
                </Fact>
                <Fact name="Listings" wide>
                    {totalListings === 0 ? (
                        'None yet'
                    ) : (
                        <ul className="admin-job-counts">
                            {Object.entries(jobStatusWords).map(([status, words]) => (
                                <li key={status} className="admin-job-count">
                                    {words}: <strong>{employer.jobCounts[status]}</strong>
                                </li>
                            ))}
                        </ul>
                    )}
                </Fact>
                {employer.note && (
                    <Fact name="Reason the employer sees" wide>{employer.note}</Fact>
                )}
            </dl>

            {/* Opens the admin's own email app (no email is sent by ScoutSearch) */}
            {employer.loginEmail && (
                <p className="admin-email">
                    <a className="admin-email-link" href={emailLink(employer)}>Email this employer</a>
                    <span className="admin-email-hint"> Opens your email app, addressed to their login email.</span>
                </p>
            )}

            {/* The actions. Each state shows only the ones that change it */}
            <div className="admin-actions">
                {employer.status !== 'verified' && (
                    // aria-disabled (not "disabled") keeps the button reachable with
                    // Tab while it's sending; act() ignores clicks meanwhile
                    <button
                        type="button"
                        className="admin-button"
                        aria-disabled={Boolean(busy)}
                        aria-describedby={base + '-verify-hint'}
                        onClick={() => act('verified', '')}
                    >
                        {busy === 'verified' ? 'Verifying...' : 'Verify'}
                    </button>
                )}
                {employer.status !== 'rejected' && (
                    <button
                        type="button"
                        ref={rejectRef}
                        className="admin-button-other"
                        aria-disabled={Boolean(busy)}
                        aria-expanded={action === 'rejected'}
                        aria-controls={action === 'rejected' ? base + '-panel' : undefined}
                        onClick={() => !busy && open('rejected')}
                    >
                        Reject
                    </button>
                )}
                {employer.status !== 'suspended' && (
                    <button
                        type="button"
                        ref={suspendRef}
                        className="admin-button-other admin-button-warning"
                        aria-disabled={Boolean(busy)}
                        aria-expanded={action === 'suspended'}
                        aria-controls={action === 'suspended' ? base + '-panel' : undefined}
                        onClick={() => !busy && open('suspended')}
                    >
                        Suspend
                    </button>
                )}
            </div>
            {employer.status !== 'verified' && (
                <p id={base + '-verify-hint'} className="admin-action-hint">
                    {restoring
                        ? 'Verify restores this account. It reopens nothing: each listing has to be sent for review and approved again.'
                        : 'Verify lets them send listings for review. It opens nothing: each listing still needs approving.'}
                </p>
            )}

            {/* The reason box, for Reject or Suspend. noValidate: our red message
                shows instead of the browser's bubble */}
            {action && (
                <form id={base + '-panel'} className="admin-panel" onSubmit={submitReason} noValidate aria-labelledby={base + '-panel-title'}>
                    <h4 id={base + '-panel-title'} className="admin-panel-title">
                        {action === 'suspended' ? 'Suspend ' + name + '?' : 'Mark ' + name + ' as needing changes'}
                    </h4>
                    {/* What it does, read along with the box (aria-describedby below) */}
                    {action === 'suspended' ? (
                        <p id={base + '-panel-text'} className="admin-warning">
                            This takes down every listing they have that's live, paused, closed, or waiting for review
                            {totalListings > 0 ? ' (they have ' + totalListings + ' in all)' : ''}, and removes their links
                            from students' trackers. Their account becomes read-only. Lifting it later reopens nothing:
                            each listing has to be approved again.
                        </p>
                    ) : (
                        <p id={base + '-panel-text'} className="admin-panel-text">
                            Their account becomes read-only until they fix their company profile and ask again. Any of
                            their listings that are live, paused, closed, or waiting for review are taken down.
                        </p>
                    )}
                    <label htmlFor={noteId} className="admin-note-label">
                        Reason the employer sees <span className="admin-note-required">(required)</span>
                    </label>
                    <p id={noteId + '-hint'} className="admin-note-hint">
                        Say what to fix, in plain words. {Array.from(note).length} of {mostNoteLetters} letters.
                    </p>
                    <textarea
                        id={noteId}
                        ref={noteRef}
                        className="admin-note-box"
                        rows={3}
                        maxLength={mostNoteLetters}
                        value={note}
                        onChange={(event) => {
                            setNote(event.target.value);
                            setNoteError('');
                        }}
                        aria-invalid={Boolean(noteError)}
                        aria-describedby={base + '-panel-text ' + noteId + '-hint ' + noteId + '-error'}
                    />
                    {/* The red reason under the box. Empty when it's fine */}
                    <p id={noteId + '-error'} className="admin-note-error">{noteError}</p>
                    <div className="admin-panel-actions">
                        <button
                            type="submit"
                            className={action === 'suspended' ? 'admin-button admin-button-danger' : 'admin-button'}
                            aria-disabled={Boolean(busy)}
                        >
                            {busy
                                ? 'Saving...'
                                : action === 'suspended' ? 'Suspend and take down every listing' : 'Mark as needing changes'}
                        </button>
                        <button type="button" className="admin-button-other" onClick={cancel}>
                            Cancel
                        </button>
                    </div>
                </form>
            )}

            {/* Why an action didn't work. role="alert" reads it out right away (WCAG) */}
            {cardError && <p role="alert" className="admin-card-error">{cardError}</p>}
        </article>
    );
}

// ---------- The whole page ----------
function Companies() {
    // Which companies to show: a state ('awaiting', ...) or '' for all
    const [filter, setFilter] = useState('awaiting');
    // 'loading' (asking the server), 'ready', or 'error' (couldn't load the list)
    const [loadState, setLoadState] = useState('loading');
    // Why it couldn't load (shown with Try again)
    const [loadMessage, setLoadMessage] = useState('');
    // The companies
    const [employers, setEmployers] = useState([]);
    // Goes up by one to load the list again (Try again, or after an action)
    const [tries, setTries] = useState(0);
    // The message after an action: { words } (a new object each time, so the
    // focus moves to it even when the words are the same as last time)
    const [message, setMessage] = useState(null);
    // The message's box, so the focus can move to it
    const messageRef = useRef(null);

    // Load the list when the page opens, when the filter changes, and after
    // Try again or an action. While reloading after an action, the old list
    // stays on screen until the new one arrives
    useEffect(() => {
        // "active" turns false if the filter changes (or you leave the page)
        // before the server answers, so an old answer never replaces a newer one
        let active = true;
        listEmployers(filter)
            .then((list) => {
                if (!active) return;
                setEmployers(list);
                setLoadState('ready');
            })
            .catch((error) => {
                if (!active) return;
                setLoadMessage(error.message);
                setLoadState('error');
            });
        return () => {
            active = false;
        };
    }, [filter, tries]);

    // After an action, the keyboard focus moves to the message, so screen
    // readers read what happened and Tab carries on from the top of the list (WCAG)
    useEffect(() => {
        if (message) messageRef.current?.focus();
    }, [message]);

    // The filter changed: show "Loading..." and ask for that list
    function changeFilter(event) {
        setFilter(event.target.value);
        setLoadState('loading');
        setMessage(null);
    }

    // An action worked: say what happened, and load the list again
    function handleDone(words) {
        setMessage({ words: words });
        setTries((count) => count + 1);
    }

    return (
        <section className="admin-section" aria-labelledby="admin-companies-title">
            <h2 id="admin-companies-title" className="admin-section-title">Companies</h2>
            <p className="admin-section-intro">
                Use their website and their <strong>confirmed login email</strong> to check them. The business
                email is typed by the employer and isn't checked. A flag is something to look at, not a reason
                to say no by itself.
            </p>

            {/* The filter: a list to pick from, with a label (WCAG) */}
            <div className="admin-filter">
                <label htmlFor="admin-filter" className="admin-filter-label">Show</label>
                <select id="admin-filter" className="admin-filter-select" value={filter} onChange={changeFilter}>
                    {employerStatuses.map((status) => (
                        <option key={status.value} value={status.value}>{status.label}</option>
                    ))}
                    <option value="">All</option>
                </select>
            </div>

            {/* What the last action did. role="status" reads it out, and
                tabIndex -1 lets the code put the focus on it (it isn't a Tab stop).
                It's always on the page (empty until an action), so screen
                readers notice when words appear in it */}
            <p
                ref={messageRef}
                role="status"
                tabIndex={-1}
                className={'admin-message' + (message ? ' admin-message-shown' : '')}
            >
                {message ? message.words : ''}
            </p>

            {/* "Loading companies..." or "3 companies waiting for review." */}
            {loadState !== 'error' && (
                <p role="status" className="admin-list-status">
                    {loadState === 'loading' ? 'Loading companies...' : countWords(employers.length, filter)}
                </p>
            )}

            {/* Couldn't load the list: say so, with a way to try again */}
            {loadState === 'error' && (
                <div className="admin-load-error">
                    <p role="alert">Couldn't load the companies: {loadMessage}</p>
                    <button
                        type="button"
                        className="admin-button-other"
                        onClick={() => {
                            setLoadState('loading');
                            setTries(tries + 1);
                        }}
                    >
                        Try again
                    </button>
                </div>
            )}

            {loadState === 'ready' && employers.length > 0 && (
                <ul className="admin-company-list">
                    {employers.map((employer) => (
                        <li key={employer.id}>
                            <CompanyCard
                                employer={employer}
                                onDone={handleDone}
                                onReload={() => setTries((count) => count + 1)}
                            />
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

function AdminReview() {
    const [params] = useSearchParams();
    const requested = params.get('tab');
    const section = requested === 'listings' || requested === 'reports' ? requested : 'companies';

    return (
        <>
            <title>Review | ScoutSearch</title>
            <NavBar />
            <main className="admin-page">
                <h1 className="admin-title">Review</h1>
                <nav className="admin-section-links" aria-label="Review sections">
                    <Link to="/admin" className="admin-button-other" aria-current={section === 'companies' ? 'page' : undefined}>Companies</Link>
                    <Link to="/admin?tab=listings" className="admin-button-other" aria-current={section === 'listings' ? 'page' : undefined}>Listings</Link>
                    <Link to="/admin?tab=reports" className="admin-button-other" aria-current={section === 'reports' ? 'page' : undefined}>Reports</Link>
                </nav>
                {section === 'companies' ? <Companies /> : <AdminQueues key={section} section={section} requestedStatus={params.get('status')} />}
            </main>
        </>
    );
}

// "export default" lets other files import AdminReview (App.jsx does this).
export default AdminReview;

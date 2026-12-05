// EmployerSetup.jsx is the employer setup (yoursite.com/employer/setup): an
// employer's welcome guide. It turns a logged-in account into an employer
// account: someone who posts internships, co-ops, research positions, or
// programs for an organization.
// Who lands here:
//   - people who picked Employer on Sign up (Log in, the welcome guide, and
//     /home all send them here until it's done)
//   - students who pressed "Hiring instead?" on the welcome guide
//   - an employer whose organization wasn't verified, to ask us to check again
//     (the banner on the employer pages links here)
// What it asks: the organization's name, and a required checkbox (18 or older,
// allowed to post for it, and the rules). Then the server (POST
// /api/auth/employer-request, through becomeEmployer in data/my-account.js)
// makes it an employer account, and our team checks the organization.
// Screens, one at a time:
//   "Before you switch"   only for a student account that already uses the
//                         student pages: they go away for an employer account
//   "Your organization"   the name and the checkbox
//   "You're set up"       what happens next, and a link to the company profile
//   A high school account can't become an employer account (many students are
//   under 18, and employers must be adults), so it gets an explanation instead.
// The styles for this page are in index.css, under "Employer pages: setup".

// useState remembers what's typed and which screen shows. useRef and useEffect
// move the keyboard focus to each new screen's heading (see below)
import { useEffect, useRef, useState } from 'react';
// Link goes to another page of our site. Navigate does it as soon as it's drawn,
// and useNavigate does it from code
import { Link, Navigate, useNavigate } from 'react-router';
// The ScoutSearch logo (components/SiteLogo.jsx)
import SiteLogo from '../../components/SiteLogo.jsx';
// What kind of account this is, turning it into an employer account, and what
// was picked on Sign up (data/my-account.js)
import { becomeEmployer, rememberSignupChoice, useMyAccount } from '../../data/my-account.js';
// The student profile, to know if this account already uses the student pages,
// or says high school (data/profile.js)
import { useMyProfile } from '../../data/profile.js';
// The most letters the name can have (data/employer-company.js)
import { companyMost } from '../../data/employer-company.js';
// Whose account it is, read before waiting for the server (login-status.js)
import { loggedInId } from '../../login-status.js';

// ---------- The rules ----------
// Shown above the checkbox, so everyone reads them before agreeing
const rules = [
    { id: 'money', text: 'Never ask students for money: no fees, deposits, or paid training.' },
    { id: 'details', text: 'Never ask for personal details like a Social Security number, bank details, or a photo ID to apply.' },
    { id: 'laws', text: 'Follow child labor and pay laws. Many students are under 18.' },
];

// ---------- The whole page ----------
function EmployerSetup() {
    const navigate = useNavigate();
    const account = useMyAccount();
    const profile = useMyProfile();

    // true once a student who already uses the student pages pressed
    // "Switch to an employer account" on the "Before you switch" screen
    const [warningAccepted, setWarningAccepted] = useState(false);
    // The organization's name once it's set up. While it's '' the setup isn't
    // done; once it has a name, the "You're set up" screen shows.
    // doneAgain: true when it was "Ask us to check again" (the words differ a little)
    const [doneName, setDoneName] = useState('');
    const [doneAgain, setDoneAgain] = useState(false);
    // What's typed in the name box. null means "nothing typed yet", so the box
    // shows the name the account already has (when asking us to check again)
    const [typedName, setTypedName] = useState(null);
    // The checkbox ("I'm 18 or older, ...")
    const [agreed, setAgreed] = useState(false);
    // The red messages next to the name box and the checkbox ({} = nothing wrong)
    const [errors, setErrors] = useState({});
    // A message that isn't about one box ("You already asked today", ...)
    const [message, setMessage] = useState('');
    // true while the server is setting it up, so the button can't be pressed twice
    const [sending, setSending] = useState(false);

    // Which kind of account, and is it asking us to check again?
    const isEmployer = account.role === 'employer';
    const askingAgain = isEmployer && account.employerStatus === 'rejected';
    // The name box shows what's typed, or the account's name to start with
    const companyName = typedName ?? (askingAgain ? account.companyName : '');

    // Which screen shows. (Worked out on every redraw from what we know)
    let screen = 'form';
    if (doneName) {
        screen = 'done';
    } else if (!isEmployer && profile.state === 'loading' && !profile.known) {
        // Waiting to hear if this account already uses the student pages
        screen = 'checking';
    } else if (!isEmployer && profile.data.level === 'high-school') {
        screen = 'high-school';
    } else if (!isEmployer && profile.state === 'ready' && !profile.needsGuide && !warningAccepted) {
        // This student account finished (or skipped) the welcome guide, so it
        // already uses the student pages
        screen = 'warning';
    }

    // After the screen changes, put the keyboard focus on the new screen's
    // heading, so screen readers read it and Tab starts from there (WCAG).
    // shownScreen remembers the screen that was last focused, so this skips the
    // first time the page shows up (App.jsx already focuses the page's <h1> then)
    const headingRef = useRef(null);
    const shownScreen = useRef(screen);
    useEffect(() => {
        if (shownScreen.current === screen) return;
        shownScreen.current = screen;
        headingRef.current?.focus();
    }, [screen]);

    // An employer that's already set up (and not asking us to check again) has
    // nothing to do here: go to the employer pages. (Not while the setup is being
    // sent, or after it just finished: the account turns into an employer account
    // a moment before "You're set up" shows, and that's the last screen)
    if (isEmployer && !askingAgain && !doneName && !sending) {
        return <Navigate to="/employer" replace />;
    }

    // "Set up my employer account" (or "Ask us to check again")
    async function handleSubmit(event) {
        // Normally sending a form reloads the whole page. This stops that
        event.preventDefault();
        // Already sending: ignore a second click or Enter
        if (sending) return;
        const form = event.target;
        const name = companyName.trim();

        // Check the boxes first, and put the focus on the first one that needs
        // fixing, so screen readers read its red message (WCAG).
        // Array.from counts letters the way the server does (an emoji is one)
        const newErrors = { name: '', agree: '' };
        if (name === '') newErrors.name = "Enter your organization's name.";
        else if (Array.from(name).length > companyMost.company_name) newErrors.name = `Use ${companyMost.company_name} letters or fewer.`;
        if (!agreed) newErrors.agree = 'Check this box to agree before you go on.';
        setErrors(newErrors);
        setMessage('');
        if (newErrors.name) {
            form.companyName.focus();
            return;
        }
        if (newErrors.agree) {
            form.agree.focus();
            return;
        }

        setSending(true);
        // whose: read now, before waiting for the server
        const accountId = loggedInId();
        try {
            const saved = await becomeEmployer(name, agreed, accountId);
            // It worked: show "You're set up"
            setDoneAgain(askingAgain);
            setDoneName(saved.company_name || name);
        } catch (error) {
            // The server said which box was wrong: put its message there
            const field = error.body?.field;
            if (field === 'company_name') {
                setErrors({ ...newErrors, name: error.message });
                form.companyName.focus();
            } else if (field === 'agree') {
                setErrors({ ...newErrors, agree: error.message });
                form.agree.focus();
            } else if (error.status === 409) {
                // This account can't become an employer account (a high school
                // profile, an admin, or already an employer). The server's
                // message says why
                setMessage(error.message + ' If you think that\'s a mistake, ask the ScoutSearch team.');
            } else if (error.status === 429) {
                // Asked again too soon (once a day)
                setMessage(error.message);
            } else {
                setMessage("Couldn't set up your employer account: " + error.message);
            }
        }
        setSending(false);
    }

    // "Keep using ScoutSearch as a student": for someone who picked Employer
    // on Sign up by mistake, or pressed "Hiring instead?" and changed their mind.
    // It saves "student" as the Sign up choice (so the site stops sending you
    // here), then goes to the student welcome guide, or Opportunities if it's done
    async function handleStayStudent() {
        setMessage('');
        const saved = await rememberSignupChoice('student');
        if (!saved) {
            setMessage("Couldn't switch right now. Check your internet, then try again.");
            return;
        }
        const guideDone = profile.state === 'ready' && !profile.needsGuide;
        navigate(guideDone ? '/discovery' : '/welcome', { replace: true });
    }

    return (
        <>
            {/* The name on the browser tab (WCAG) */}
            <title>Set up your employer account | ScoutSearch</title>

            {/* The top row: the logo. It isn't a link, like on the student welcome
                guide: this page is the first thing to finish */}
            <header className="employer-setup-top">
                <SiteLogo />
            </header>

            <main className="employer-setup-page">
                <div className="employer-setup-box">
                    {/* The page's one <h1> (WCAG) */}
                    <h1 className="employer-setup-title">
                        {askingAgain ? 'Ask us to check again' : 'Set up your employer account'}
                    </h1>
                    <p className="employer-setup-subtitle">
                        For organizations posting internships, co-ops, research positions, and programs
                        for high school and college students. Posting is free.
                    </p>

                    {/* ----- Waiting to hear about the student profile ----- */}
                    {screen === 'checking' && (
                        // role="status" reads it out (WCAG)
                        <p role="status" className="employer-setup-text">Checking your account...</p>
                    )}

                    {/* ----- A high school account ----- */}
                    {screen === 'high-school' && (
                        <section className="employer-setup-step" aria-labelledby="employer-setup-step-title">
                            {/* tabIndex -1 lets the code above focus the heading,
                                without making it a Tab stop */}
                            <h2 id="employer-setup-step-title" className="employer-setup-step-title" ref={headingRef} tabIndex={-1}>
                                This account can't post positions
                            </h2>
                            <p className="employer-setup-text">
                                Your profile says you're in high school. Employer accounts are for adults (18 or
                                older) who post positions for an organization, so this account stays a student account.
                            </p>
                            <p className="employer-setup-text">
                                Helping an organization find students? Ask an adult who works there to sign up as an
                                employer. If your profile is wrong, you can change "Where are you in school?" on My info.
                            </p>
                            <div className="employer-setup-buttons">
                                <Link to="/discovery" className="employer-main-button">Back to Opportunities</Link>
                                <Link to="/my-info" className="employer-other-button">Go to My info</Link>
                            </div>
                        </section>
                    )}

                    {/* ----- "Before you switch": the student pages go away ----- */}
                    {screen === 'warning' && (
                        <section className="employer-setup-step" aria-labelledby="employer-setup-step-title">
                            <h2 id="employer-setup-step-title" className="employer-setup-step-title" ref={headingRef} tabIndex={-1}>
                                Before you switch
                            </h2>
                            <p className="employer-setup-text">
                                This account already uses the student pages. An employer account can't: My applications,
                                Resume, and My info go away for this account, and Opportunities shows listings the way
                                a visitor sees them.
                            </p>
                            <p className="employer-setup-text">
                                Still looking for opportunities yourself? Keep this account, log out, and sign up again
                                as an employer with a different email (a work email works well).
                            </p>
                            <p className="employer-setup-text">
                                Want a copy of what you saved first? Use "Download my data" in{' '}
                                <Link to="/settings#privacy">Settings</Link>.
                            </p>
                            <div className="employer-setup-buttons">
                                <button type="button" className="employer-main-button" onClick={() => setWarningAccepted(true)}>
                                    Switch to an employer account
                                </button>
                                <Link to="/discovery" className="employer-other-button">Keep my student account</Link>
                            </div>
                        </section>
                    )}

                    {/* ----- "Your organization": the form ----- */}
                    {screen === 'form' && (
                        <section className="employer-setup-step" aria-labelledby="employer-setup-step-title">
                            <h2 id="employer-setup-step-title" className="employer-setup-step-title" ref={headingRef} tabIndex={-1}>
                                Your organization
                            </h2>
                            <p className="employer-setup-text">
                                {askingAgain
                                    ? 'Fixed what our team asked about? Check the name, agree to the rules again, and we\'ll check your organization again.'
                                    : 'Tell us who you\'re posting for. Our team checks every organization, and every listing, before students see it. Checking an organization usually takes 2 school days.'}
                            </p>
                            {/* The account's reason it wasn't verified, so it's right here
                                while fixing things */}
                            {askingAgain && account.employerNote && (
                                <p className="employer-setup-text employer-setup-reason">
                                    Our team said: {account.employerNote}
                                </p>
                            )}

                            {/* noValidate: our red messages show instead of the browser's bubbles */}
                            <form onSubmit={handleSubmit} noValidate>
                                {/* htmlFor connects the label to its box, so clicking the label
                                    focuses the box and screen readers read it (WCAG).
                                    aria-describedby reads the hint and the red message with it */}
                                <label htmlFor="employer-setup-name" className="employer-setup-label">
                                    Organization name
                                </label>
                                <p id="employer-setup-name-hint" className="employer-setup-hint">
                                    The name students will see on your listings, like "Maple Street Bakery" or
                                    "Northeastern Robotics Lab".
                                </p>
                                <input
                                    id="employer-setup-name"
                                    name="companyName"
                                    type="text"
                                    autoComplete="organization"
                                    maxLength={companyMost.company_name}
                                    className="employer-setup-input"
                                    value={companyName}
                                    onChange={(event) => {
                                        setTypedName(event.target.value);
                                        setErrors({ ...errors, name: '' });
                                    }}
                                    aria-invalid={Boolean(errors.name)}
                                    aria-describedby="employer-setup-name-hint employer-setup-name-error"
                                />
                                {/* The red reason under the box. Empty when the box is fine */}
                                <p id="employer-setup-name-error" className="employer-field-error">{errors.name}</p>

                                {/* The rules, before the checkbox that agrees to them */}
                                <div className="employer-setup-rules">
                                    <h3 className="employer-setup-rules-title">The rules for posting</h3>
                                    <ul className="employer-setup-rules-list">
                                        {rules.map((rule) => (
                                            <li key={rule.id}>{rule.text}</li>
                                        ))}
                                    </ul>
                                    <p className="employer-setup-hint">
                                        Students apply through your own link, and ScoutSearch never shares who they are.
                                        The full rules are in the <Link to="/terms-of-service">Terms of Service</Link>.
                                    </p>
                                </div>

                                {/* The required checkbox. The whole row is its label, so
                                    clicking the words checks it too */}
                                <label className="employer-setup-agree" htmlFor="employer-setup-agree">
                                    <input
                                        id="employer-setup-agree"
                                        name="agree"
                                        type="checkbox"
                                        className="employer-setup-checkbox"
                                        checked={agreed}
                                        onChange={(event) => {
                                            setAgreed(event.target.checked);
                                            setErrors({ ...errors, agree: '' });
                                        }}
                                        aria-invalid={Boolean(errors.agree)}
                                        aria-describedby="employer-setup-agree-error"
                                    />
                                    <span>
                                        I'm 18 or older, I'm allowed to post for this organization, and I'll follow
                                        these rules: never ask students for money or personal details, and follow
                                        child labor and pay laws.
                                    </span>
                                </label>
                                <p id="employer-setup-agree-error" className="employer-field-error">{errors.agree}</p>

                                {/* A message that isn't about one box. role="status" reads
                                    it out when it appears (WCAG) */}
                                <p role="status" className="employer-setup-message">{message}</p>

                                <div className="employer-setup-buttons">
                                    {/* aria-disabled (not "disabled") keeps the button reachable
                                        with Tab while it's sending, and handleSubmit ignores
                                        clicks meanwhile */}
                                    <button type="submit" className="employer-main-button" aria-disabled={sending}>
                                        {sending
                                            ? 'Sending...'
                                            : askingAgain ? 'Ask us to check again' : 'Set up my employer account'}
                                    </button>
                                    {/* The way out: an employer goes back to their pages, and
                                        a student keeps using the site as a student */}
                                    {askingAgain ? (
                                        <Link to="/employer" className="employer-other-button">Back to my company</Link>
                                    ) : (
                                        <button type="button" className="employer-other-button" onClick={handleStayStudent}>
                                            Keep using ScoutSearch as a student
                                        </button>
                                    )}
                                </div>
                            </form>
                        </section>
                    )}

                    {/* ----- "You're set up" ----- */}
                    {screen === 'done' && (
                        <section className="employer-setup-step" aria-labelledby="employer-setup-step-title">
                            <h2 id="employer-setup-step-title" className="employer-setup-step-title" ref={headingRef} tabIndex={-1}>
                                {doneAgain ? "We'll check again" : "You're set up"}
                            </h2>
                            <p className="employer-setup-text">
                                We're checking <strong>{doneName}</strong> now. It usually takes 2 school days. The top of
                                your employer pages always says where it stands.
                            </p>
                            <p className="employer-setup-text">
                                {doneAgain ? 'You can still change' : 'Next, fill in'} your company profile: it's what
                                our team checks, and students see parts of it next to your listings. Posting
                                opportunities comes in the next update.
                            </p>
                            <div className="employer-setup-buttons">
                                <Link to="/employer/company" className="employer-main-button">Fill in your company profile</Link>
                                <Link to="/employer" className="employer-other-button">Go to my company</Link>
                            </div>
                        </section>
                    )}
                </div>
            </main>
        </>
    );
}

// "export default" lets other files import EmployerSetup (App.jsx does this).
export default EmployerSetup;

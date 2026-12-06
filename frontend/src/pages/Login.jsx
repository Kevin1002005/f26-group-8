// Login.jsx is the Log in page (yoursite.com/login).
// There's one way to log in: Google ("Continue with Google"). Kevin decided on
// 2026-12-05 that ScoutSearch uses Google sign-in (SSO, "single sign-on") only:
// no email-and-password form, no "Forgot your password?", and no passwords to
// keep safe. Supabase keeps the accounts (in its "auth.users" table), and Google
// checks who you are, so our own backend never sees a password.
// The first time someone uses Google, Supabase makes their account, so the Sign
// up page uses the same Google login (it adds the Student / Employer choice).
// Google sends you back to THIS page, which finishes logging you in and opens
// your welcome guide (a brand-new account) or your home page (see the useEffect
// and pageAfterLogin below).
// It looks just like the Sign up page (same background, top bar, box, and
// animations), because it uses the same classes from index.css, under "Sign up page".

// useState lets the page remember a value and redraw itself when it changes.
// useEffect runs a bit of code after the page has been drawn.
import { useEffect, useState } from 'react';
// useNavigate lets the page send the user to another page of our site.
import { useNavigate } from 'react-router';
// SmoothLink is a Link that fades smoothly to the next page (components/SmoothLink.jsx).
import SmoothLink from '../components/SmoothLink.jsx';
// ServiceLogo draws the Google logo (components/ServiceLogo.jsx).
import ServiceLogo from '../components/ServiceLogo.jsx';
// SiteLogo is our own logo: the binoculars picture and the name (components/SiteLogo.jsx).
import SiteLogo from '../components/SiteLogo.jsx';
// ThemeToggle is the sun/moon button that switches Light / Dark / System
// (components/ThemeToggle.jsx).
import ThemeToggle from '../components/ThemeToggle.jsx';
// TextType: a line that types itself out, one word after another
import TextType from '../components/reactbits/TextType.jsx';
// markLoggedIn remembers that you're logged in (login-status.js)
import { markLoggedIn } from '../login-status.js';
// supabase is our one shared connection to Supabase (supabase.js).
// The Google button and the "finish logging in" step below use it
import { supabase } from '../supabase.js';
// rememberSignupChoice saves "I signed up as an employer" with the login, for
// Google sign-ups (data/my-account.js, see the useEffect below)
import { rememberSignupChoice } from '../data/my-account.js';

// The words typed after "Log in to find" at the top of the page. It types
// through them once and stops on the last one. (This list lives outside
// Login, so it stays the same list on every redraw and the typing isn't restarted)
const bannerWords = ['internships', 'co-ops', 'research positions', 'your next opportunity'];

// If a login link didn't work (Google sign-in was cancelled, or an old email
// link from before Google-only was too old or already used), Supabase adds
// "error_description" to the address (after ? or #). This gives back a
// message for that, or '' if the address has no problem in it
function linkProblem() {
    const address = window.location.search + window.location.hash;
    if (!address.includes('error_description')) return '';
    return "That didn't work. Please try logging in with Google again.";
}

// True when Supabase says this is the account's very first login: it logged in
// within a minute of being made (signing up with Google), or of confirming its
// email (an older account's "confirm your email" link). user is the account
// Supabase sends back, and those times come from Supabase's own clock, so a
// wrong clock on this computer can't change the answer. If a time is missing,
// it's false.
// fromSavedLogin: true when user comes from a login this browser already had
// (getSession below), not one that just happened. That copy keeps the login
// time it had when it was saved, so a student who finished the guide and then
// opens Log in again in that same login would still look brand new. So then it
// also has to have happened in the last 2 minutes, by this computer's clock
// (if that clock is wrong, it just goes to Opportunities, and RequireLogin
// still sends a brand-new account to the guide once the server answers)
function isFirstLogin(user, fromSavedLogin) {
    // Date.parse turns a time like "2026-11-22T15:04:05Z" into milliseconds
    // (NaN if it isn't a time). "??" uses the right side when the left is missing
    const start = Date.parse(user?.email_confirmed_at ?? user?.created_at ?? '');
    const login = Date.parse(user?.last_sign_in_at ?? '');
    if (Number.isNaN(start) || Number.isNaN(login)) return false;
    // 120,000 milliseconds = 2 minutes
    if (fromSavedLogin && Math.abs(Date.now() - login) > 120000) return false;
    // Math.abs: how far apart they are, either way. 60,000 milliseconds = 1 minute
    return Math.abs(login - start) < 60000;
}

// The "?next=" part of the address, but only if it's one of the two words this
// page knows ('welcome' or 'employer'), so nobody can make a link that sends
// people somewhere else. '' when there's none
function nextWord() {
    const next = new URLSearchParams(window.location.search).get('next');
    return next === 'welcome' || next === 'employer' ? next : '';
}

// Where to go after logging in: a brand-new account goes straight to its
// welcome guide, to set up before anything else: the student guide
// (pages/Welcome.jsx), or the employer setup (pages/employer/EmployerSetup.jsx)
// for people who picked Employer on Sign up. Everyone else goes to /home, which
// sends each kind of account to its own home page (App.jsx): Opportunities for
// students, /employer for employers.
// It's brand new when:
// - the address ends in ?next=employer (Sign up's Google button adds it for
//   employers, Signup.jsx) or ?next=welcome (older "confirm your email" links)
// - or it's the account's first login (isFirstLogin above): signing up with
//   Google. Then what you picked on Sign up (signup_as, saved with the login)
//   says which guide
// (Before, new accounts landed on Opportunities and only got sent to the guide
// once our server answered, which can take a minute when it's waking up.
// RequireLogin.jsx still does that for anyone these miss. And if someone
// who already did the guide gets sent there, the guide sends them on
// once the server answers, see Welcome.jsx and EmployerSetup.jsx)
// fromSavedLogin: see isFirstLogin above
function pageAfterLogin(user, fromSavedLogin) {
    const next = nextWord();
    if (next === 'employer') return '/employer/setup';
    if (next === 'welcome') return '/welcome';
    if (isFirstLogin(user, fromSavedLogin)) {
        return user?.user_metadata?.signup_as === 'employer' ? '/employer/setup' : '/welcome';
    }
    return '/home';
}

function Login() {
    // "message" is the text shown under the Google button. It starts empty (''),
    // unless the address says a login didn't work (see linkProblem above).
    // Calling setMessage('...') changes it, and React updates the page.
    const [message, setMessage] = useState(linkProblem);

    // true while we're sending you to Google, so the button says "Opening
    // Google..." and a second click is ignored (see handleGoogle)
    const [openingGoogle, setOpeningGoogle] = useState(false);

    // navigate('/home') // Sends the user to their home page after logging in
    const navigate = useNavigate();

    // After you pick your account on Google's site, Google sends you back to
    // THIS page with a one-time code in the address bar (?code=...).
    // Importing supabase.js above is enough for Supabase to see that code and
    // swap it for a real login. getSession() waits for that swap to finish,
    // then tells us if someone is logged in. If they are, go to the welcome
    // guide (a brand-new account) or your home page (see pageAfterLogin above).
    // (This also sends people who are already logged in straight there.)
    useEffect(() => {
        // supabase is null when .env.local is missing (see supabase.js), so skip this
        if (!supabase) return;
        // "active" turns false if you leave this page before Supabase answers
        // (finishing a Google login can take a moment). Without it, a slow
        // answer could still pull you to Opportunities from wherever you went
        let active = true;
        supabase.auth.getSession().then(({ data }) => {
            if (active && data.session) {
                // The id says WHO is logged in (login-status.js uses it to keep
                // each person's resume and tracker apart)
                markLoggedIn(data.session.user.id);
                // Coming back from Google after picking Employer on Sign up:
                // Google doesn't carry that choice, so save it with the login now.
                // Then it's still known if you leave before finishing the
                // employer setup and log in again later (data/my-account.js)
                if (nextWord() === 'employer') rememberSignupChoice('employer');
                // replace: swaps Log in out of the browser's history. Otherwise
                // Back from Opportunities would open Log in, which would see the
                // login and push you forward again, so Back could never get past it
                // (true: this login may be one the browser already had, see isFirstLogin)
                navigate(pageAfterLogin(data.session.user, true), { replace: true });
            }
        });
        // The clean-up: runs when you leave the page
        return () => {
            active = false;
        };
    }, [navigate]);

    // Runs when the Google button is clicked.
    // "async" lets us "await": wait for Supabase to answer before going on
    async function handleGoogle() {
        // If it's already on its way to Google, ignore a second click
        if (openingGoogle) return;
        setMessage('');

        // supabase is null when .env.local is missing (see supabase.js)
        if (!supabase) {
            console.error('Google log in: VITE_SUPABASE_URL or VITE_SUPABASE_PUBLISHABLE_KEY is missing from .env.local');
            setMessage("Couldn't start Google log in. Please try again.");
            return;
        }

        setOpeningGoogle(true);
        // This leaves our site and goes to Google's sign-in page.
        // redirectTo is where Google sends you back afterward: this Log in
        // page, so the useEffect above can finish logging you in. If this page
        // was opened with ?next=welcome or ?next=employer, it's kept, so you
        // still land on your guide.
        // window.location.origin is the start of our address (http://localhost:5173)
        const next = nextWord();
        const { error } = await supabase.auth.signInWithOAuth({
            provider: 'google',
            options: {
                redirectTo: window.location.origin + '/login' + (next ? '?next=' + next : ''),
                // Without this, Google quietly reuses whichever Google account
                // the browser is already signed into, so you can't pick a
                // different one (like your school account vs. a personal one).
                // prompt: 'select_account' tells Google to always show its
                // "Choose an account" screen first.
                queryParams: { prompt: 'select_account' },
            },
        });
        // An error here means Supabase isn't set up right (for example, the
        // keys in .env.local are missing). The real reason goes to the console (F12)
        if (error) {
            console.error('Google log in failed:', error);
            setMessage("Couldn't start Google log in. Please try again.");
            setOpeningGoogle(false);
        }
    }

    return (
        // "about-site" gives the page the About page's light blue background, fonts,
        // and keyboard outlines. "signup-site" adds the Sign up page's background
        // (a faint grid and a soft glow, in index.css)
        <div className="about-site signup-site">
            {/* <title> is the name shown on the browser tab (WCAG) */}
            <title>Log in | ScoutSearch</title>

            {/* The bar at the top, the same one the Sign up page has. It has the
                logo and the section tabs. The logo goes back to the About page */}
            <header className="about-bar">
                <div className="about-inner about-bar-row">
                    <SmoothLink className="about-logo" to="/about">
                        <SiteLogo />
                    </SmoothLink>

                    {/* The same section tabs as the About page's top bar.
                        aria-label="Sections" is the name screen readers say for this nav.
                        These are plain <a href> links, not <Link>, on purpose: they
                        jump to a spot on ANOTHER page, and <Link> wouldn't scroll
                        down to it. (The site reloads, which is fine here) */}
                    <nav className="about-bar-nav" aria-label="Sections">
                        <ul className="about-bar-links">
                            <li><a href="/about#who-its-for">Who it's for</a></li>
                            <li><a href="/about#why-use-our-platform">Why use our platform?</a></li>
                            <li><a href="/about#who-we-are">Who we are</a></li>
                            <li><a href="/about#questions">Questions</a></li>
                        </ul>
                    </nav>

                    {/* The sun/moon button, at the right end of the bar, where Log
                        in is on the About page. "about-bar-actions" keeps it in the
                        first row on small screens, so it's never hidden */}
                    <div className="about-bar-actions">
                        <ThemeToggle />
                    </div>
                </div>
            </header>

            {/* <main> tells screen readers where the main content starts */}
            <main className="signup-main">
                {/* "Log in to find ..." typed out above the box. It's a <p>, not a
                    heading: the page's one <h1> is "Log in" inside the box */}
                <TextType
                    as="p"
                    className="signup-banner"
                    prefix="Log in to find"
                    words={bannerWords}
                />

                {/* "signup-box" is the pale blue box around the button */}
                <div className="signup-box">
                    {/* <h1> is the main heading. Each page should have only one */}
                    <h1 className="signup-title">Log in</h1>
                    <p className="signup-intro">Welcome back to ScoutSearch. Log in with your Google account.</p>

                    {/* The "Continue with Google" button: the one way to log in.
                        type="button" because there's no form to send. While it's on
                        its way to Google the words change to "Opening Google...", and
                        aria-disabled (not "disabled") keeps the keyboard focus on the
                        button; handleGoogle ignores clicks while it's on */}
                    <div className="signup-social-list">
                        <button
                            type="button"
                            className="signup-social-button"
                            onClick={handleGoogle}
                            aria-disabled={openingGoogle}
                        >
                            <ServiceLogo name="google" />
                            {openingGoogle ? 'Opening Google...' : 'Continue with Google'}
                        </button>
                    </div>

                    {/* Shows the message when something didn't work. role="status" makes
                        screen readers read the message out loud when it appears (WCAG) */}
                    <p role="status" className="signup-message">{message}</p>
                </div>

                {/* For people who don't have an account yet. It fades smoothly to
                    the Sign up page (with Employer already picked, if this page was
                    opened for an employer: ?next=employer) */}
                <p className="signup-switch">
                    New to ScoutSearch? <SmoothLink to={nextWord() === 'employer' ? '/signup?as=employer' : '/signup'}>Sign up</SmoothLink>
                </p>
            </main>
        </div>
    )
}

// Lets App.jsx import this page.
export default Login

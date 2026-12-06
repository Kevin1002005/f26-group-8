// RequireLogin.jsx stands in front of every page you have to be logged in to see
// (My applications, Resume, My info, Settings, the employer pages, ...).
// App.jsx puts those pages inside it.
// - Logged in: it shows the page you asked for.
// - Not logged in: it sends you to the Log in page instead.
// - Some pages are only for one kind of account (props.only, below). Open one
//   that isn't for yours, and it sends you to your own home page instead
//   (a student's is Opportunities, an employer's is /employer).
// - A student who hasn't finished (or skipped) the welcome guide yet: it sends
//   you to the guide (/welcome) first, so a new account sets up its profile
//   before using the site. Only students: employers and admins never see it.
//
// IMPORTANT: this only hides pages. Anyone can open the browser's DevTools and
// pretend to be logged in (login-status.js just checks localStorage), or pretend
// to be an employer. The real protection is the backend refusing to send data
// without a valid token and the right role (authenticateToken and requireRole in
// backend/src/middleware.ts). This is the "door"; the backend is the "safe".

// Navigate sends the visitor to a different address.
// Outlet means "whichever page inside me matched the address".
// useLocation says which page that is (so the guide doesn't send you to itself)
import { Navigate, Outlet, useLocation } from 'react-router';
// useLoggedInId gives the logged-in account's id, or null (login-status.js).
// Log in, Sign up, and the Google login all call markLoggedIn() first, so this
// sees all three. It also redraws this guard whenever the login changes, so
// logging out in another tab (or a login that runs out) closes this page too
import { useLoggedInId } from '../login-status.js';
// useMyProfile says if you still need the welcome guide (data/profile.js)
import { useMyProfile } from '../data/profile.js';
// useMyAccount says what kind of account you are (student, employer, admin),
// homePageFor says where each kind starts, and reloadMyAccount asks the
// server again (the "Try again" button below). All in data/my-account.js
import { homePageFor, reloadMyAccount, useMyAccount } from '../data/my-account.js';

// Pages the welcome guide never sends you away from: the guide itself, and the
// employer setup (people setting up an employer account don't need the student guide)
const guideFreePages = ['/welcome', '/employer/setup'];

// Shown while we wait for the server to say what kind of account this is.
// role="status" makes screen readers read it out (WCAG). The styles are in
// index.css, under "Employer pages: checking your account"
function CheckingAccount() {
    return (
        <main className="account-check-page">
            <p role="status" className="account-check-message">Checking your account...</p>
        </main>
    );
}

// Shown when the server couldn't be reached and this browser doesn't know what
// kind of account this is yet, on a page that isn't for students.
// "Try again" asks the server again
function AccountCheckFailed() {
    return (
        <main className="account-check-page">
            {/* role="alert" reads it out right away (WCAG) */}
            <p role="alert" className="account-check-message">
                We couldn't check your account. Check your internet, then try again.
            </p>
            <button type="button" className="account-check-button" onClick={reloadMyAccount}>
                Try again
            </button>
        </main>
    );
}

// props.allowGuests: true for a page anyone may see without an account (only
// Opportunities, so counselors can share a link to it). Logged out, that page
// shows as a guest; logged in, it works like the other pages below.
// props.only: a list of the kinds of account the pages inside are for, like
// only={['student']} or only={['employer']}. Leave it out for pages every
// logged-in account can use (Settings)
function RequireLogin(props) {
    const loggedInId = useLoggedInId();
    const account = useMyAccount();
    const profile = useMyProfile(account.role === 'student');
    const location = useLocation();

    // A guest on a page that allows guests: show it (it knows you're a guest
    // from login-status.js too, and leaves out what needs an account)
    if (!loggedInId && props.allowGuests) {
        return <Outlet />;
    }

    if (!loggedInId) {
        // "replace" swaps the locked page out of the browser's history, so
        // pressing Back from Log in doesn't bounce you into the lock again
        return <Navigate to="/login" replace />;
    }

    // account.role is what the server said (or, until it answers, what this
    // browser remembered from last time). account.state says which:
    //   'ready'    the server answered this visit, so the role is sure
    //   'loading'  still waiting (the server can take a minute to wake up)
    //   'error'    the server couldn't be reached
    if (props.only) {
        const allowed = account.role !== null && props.only.includes(account.role);
        if (!allowed) {
            // The server said (or, offline, this browser remembers) a different
            // kind of account: go to your own home page instead
            if (account.role !== null && account.state !== 'loading') {
                return <Navigate to={homePageFor(account.role)} replace />;
            }
            // Offline, and this browser doesn't know your role. Student pages
            // still open, the way they did before roles existed: most accounts
            // are students, and those pages keep working offline
            if (account.state === 'error' && props.only.includes('student') && account.role === null) {
                return <Outlet />;
            }
            if (account.state === 'error' && account.role === null) {
                return <AccountCheckFailed />;
            }
            // Still waiting: never send anyone away before the server has
            // answered (a remembered role that doesn't fit could be out of date)
            return <CheckingAccount />;
        }
    }

    // The welcome guide is for students only. needsGuide is only true once the
    // server has said so. While it's still answering (or can't be reached), the
    // page shows as normal. Employers and admins have no student profile, so
    // their needsGuide is true too: that's why the role has to be 'student'.
    // toLowerCase: addresses ignore capitals (/Welcome is the same page)
    const page = location.pathname.toLowerCase().replace(/\/+$/, '');
    if (account.role === 'student' && profile.needsGuide && !guideFreePages.includes(page)) {
        return <Navigate to="/welcome" replace />;
    }

    // Logged in, and the page is for you: show the page that matched (My info, Settings, ...)
    return <Outlet />;
}

// "export default" lets other files import RequireLogin (App.jsx does this).
export default RequireLogin;

// RequireLogin.jsx stands in front of every page you have to be logged in to see
// (My applications, Resume, My info, Settings, ...). App.jsx puts those pages inside it.
// - Logged in: it shows the page you asked for.
// - Not logged in: it sends you to the Log in page instead.
// - Logged in, but you haven't confirmed you're 18 or older yet (an account from
//   before ScoutSearch was 18+, or a Google sign-up): it sends you to the one-time
//   "Confirm your age" page (/confirm-age) before anything else (age.js says why).
// - Logged in, but you haven't finished (or skipped) the welcome guide yet:
//   it sends you to the guide (/welcome) first, so a new account sets up its
//   profile before using the site.
//
// IMPORTANT: this only hides pages. Anyone can open the browser's DevTools and
// pretend to be logged in (login-status.js just checks localStorage). The real
// protection is the backend refusing to send data without a valid token
// (authenticateToken in backend/src/middleware.ts). This is the "door";
// the backend is the "safe".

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
// useCurrentUser says if you've confirmed you're 18 or older (use-current-user.js)
import { useCurrentUser } from '../use-current-user.js';

// props.allowGuests: true for a page anyone may see without an account (only
// Opportunities, so counselors can share a link to it). Logged out, that page
// shows as a guest; logged in, it still sends you to the welcome guide first,
// like every other page
function RequireLogin(props) {
    const loggedInId = useLoggedInId();
    const profile = useMyProfile();
    const me = useCurrentUser();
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

    // 18 or older first (age.js). Until Supabase has said who's logged in (usually a split
    // second; this browser remembers accounts that confirmed already, so they don't wait),
    // show a "Loading" line rather than a page they might not be allowed to see. It's hidden
    // on screen, but role="status" tells screen readers the page is on its way (WCAG), like
    // the one in App.jsx
    if (me.adultConfirmed === null) {
        return <p role="status" className="sr-only">Loading page...</p>;
    }
    if (me.adultConfirmed === false) {
        return location.pathname === '/confirm-age' ? <Outlet /> : <Navigate to="/confirm-age" replace />;
    }

    // needsGuide is only true once the server has said so. While it's still
    // answering (or can't be reached), the page shows as normal
    if (profile.needsGuide && location.pathname !== '/welcome' && location.pathname !== '/confirm-age') {
        return <Navigate to="/welcome" replace />;
    }

    // Logged in: show the page that matched (My info, Settings, ...)
    return <Outlet />;
}

// "export default" lets other files import RequireLogin (App.jsx does this).
export default RequireLogin;

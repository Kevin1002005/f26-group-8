// NavBar.jsx is the bar across the top of every page you see logged in. It
// stays at the top while you scroll. Its links depend on what kind of account
// you are (data/my-account.js):
//   students:   Opportunities, My applications, Resume, and My info
//   employers:  My company (the employer pages) and Opportunities
//   admins:     Review (the admin page, /admin) and Opportunities
// It started out as part of the Feed page, which is why its class names still
// start with "feed-" (the Feed was taken out in 2026-11). The styles are in
// index.css, under "Top bar (NavBar)" and "Top bar: employer and admin links".
// Every page that needs it imports it with:
//   import NavBar from "../components/NavBar.jsx";
// Hiding a link here never protects a page: RequireLogin.jsx and the backend do that.

// Link makes a clickable link to another page of our site.
// NavLink is a Link that knows when its page is the one you're on: it adds
// aria-current="page", which index.css uses to underline it in blue, and
// which screen readers announce as "current page" (WCAG).
import { Link, NavLink } from "react-router";
// AccountMenu is your circle and the dropdown it opens (components/AccountMenu.jsx).
import AccountMenu from "./AccountMenu.jsx";
// SiteLogo is the binoculars picture and the name (components/SiteLogo.jsx).
import SiteLogo from "./SiteLogo.jsx";
// ThemeToggle is the sun/moon button that switches Light / Dark / System (components/ThemeToggle.jsx).
import ThemeToggle from "./ThemeToggle.jsx";
// useMyAccount says what kind of account is logged in (data/my-account.js)
import { useMyAccount } from "../data/my-account.js";

// The top bar
function NavBar() {
  const account = useMyAccount();
  // Which set of links to show. If the server can't be reached and this
  // browser doesn't remember the role, it's the student links, like before roles
  // existed (most accounts are students). While the very first answer is still
  // on its way, role stays null and only Opportunities shows, so an employer
  // never sees student links flash by
  const role = account.role ?? (account.state === "error" ? "student" : null);

  return (
    // <nav> tells screen readers this is the site's navigation (WCAG).
    // aria-label="Main" names it, so it can be told apart from other
    // sets of links on a page (like "My info parts" on the My info page)
    <nav className="feed-nav" aria-label="Main">
      {/* Left side: the site name. There used to be a search box here too,
          but it didn't search anything, and on Discovery it sat right above
          Discovery's own search box (the one that works), so it was taken out */}
      <div className="feed-nav-left">
        {/* The logo. Clicking it goes back to the About page, the site's front
            page, so you can always get there from inside the app. (Your home
            page is in the links on the right. On About, the Home button brings
            you back to it) */}
        <Link to="/about" className="feed-nav-logo">
          <SiteLogo />
        </Link>
      </div>
      {/* Right side: links to other pages, the sun/moon button, then your circle.
          (Feed, Network, and Messages used to be here too. They were taken out
          in 2026-11, when ScoutSearch became about opportunities and resumes) */}
      <div className="feed-nav-right">
        {/* Employers: their own pages (/employer), first, because that's their
            home. NavLink marks it as the current page on every /employer page */}
        {role === "employer" && <NavLink to="/employer">My company</NavLink>}
        {/* Admins: the admin page (/admin), where the team checks employers.
            First too, because it's their home */}
        {role === "admin" && <NavLink to="/admin">Review</NavLink>}
        {/* The Discovery page: internships, co-ops, and jobs. Every kind of
            account has it (employers and admins see what students see).
            "Opportunities" is too long for the phone top bar, so phones show
            "Jobs" instead (index.css swaps them, hiding the other word with
            display: none). No aria-label: screen readers and voice control then
            use whichever word is showing, so saying "tap Jobs" works (WCAG) */}
        <NavLink to="/discovery">
          <span className="feed-nav-long-word">Opportunities</span>
          <span className="feed-nav-short-word">Jobs</span>
        </NavLink>
        {/* The student pages. "role === 'student' && (...)" means "only draw
            these for students". <>...</> groups them without adding a box */}
        {role === "student" && (
          <>
            {/* The Application tracker: the jobs you saved or applied to */}
            <NavLink to="/applications">My applications</NavLink>
            {/* The Resume builder: fill in a form, download a PDF. It used to be
                only in the circle's dropdown */}
            <NavLink to="/resume">Resume</NavLink>
            {/* Your details (what used to be "Edit profile"): only you see them,
                and Opportunities uses them to find jobs that fit you */}
            <NavLink to="/my-info">My info</NavLink>
          </>
        )}
        {/* Switches Light / Dark / System. On phones this row moves under the
            logo, so it's still in the top bar, never hidden */}
        <ThemeToggle />
        {/* Your circle. Clicking it opens a dropdown with Settings and Log out */}
        <AccountMenu />
      </div>
    </nav>
  );
}

// "export default" lets other files import NavBar (every logged-in page does this).
export default NavBar;

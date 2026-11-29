// ConfirmAge.jsx is the one-time "Confirm your age" page (yoursite.com/confirm-age).
// ScoutSearch is for people 18 and older (age.js says why). Accounts made before that, and
// everyone who signs up with Google (Google doesn't tell us a birthday), see this page once,
// before anything else: RequireLogin.jsx sends them here.
// - 18 or older: it saves that they confirmed it (never the birthday itself, see age.js) and
//   goes on to the site
// - younger: it says the site is for 18 and older, with buttons to delete the account (and
//   everything in it) or to log out
// The styles are the Sign up page's (index.css, "Sign up page"): same box, same boxes and buttons.

// useState remembers what's typed and what's showing; useRef and useEffect move the keyboard
// focus when the page changes (WCAG)
import { useEffect, useRef, useState } from "react";
// Navigate sends you on (once you've confirmed); useNavigate does it from code
import { Navigate, useNavigate } from "react-router";
// How old a date of birth makes someone, saving "confirmed 18 or older", and this tab
// remembering an "under 18" (age.js)
import { ageOn, ageRefusedHere, markConfirmedAdult, rememberAgeRefused, youngestAge } from "../age.js";
// Whether this account has confirmed already (use-current-user.js)
import { useCurrentUser } from "../use-current-user.js";
// api() talks to our backend (for deleting the account)
import { api } from "../api.js";
// Logging out, and deleting this browser's copies of the account (login-status.js)
import { forgetAccountCopies, loggedInId, markLoggedOut } from "../login-status.js";

function ConfirmAge() {
  const me = useCurrentUser();
  const navigate = useNavigate();
  // what's typed in the date box ("YYYY-MM-DD"), and the red message under it
  const [birthday, setBirthday] = useState("");
  const [error, setError] = useState("");
  // true while it saves (the button says "Saving..." and a second press is ignored)
  const [saving, setSaving] = useState(false);
  // true once the date said they're younger than youngestAge: the page changes to say so.
  // It starts true if this tab was already told (on Sign up or here), so reloading the page
  // doesn't just ask again (ageRefusedHere in age.js)
  const [tooYoung, setTooYoung] = useState(ageRefusedHere);
  // a sentence when something can't be done (saving, Delete), read out by screen readers
  const [message, setMessage] = useState("");
  // the "18 and older" heading, so the keyboard focus can go there when the page changes,
  // and screen readers read it out (WCAG)
  const headingRef = useRef(null);
  useEffect(() => {
    if (tooYoung) headingRef.current?.focus();
  }, [tooYoung]);

  // Already confirmed (say, in another tab): nothing to do here. Not while saving, though:
  // Supabase says "confirmed" before the fresh login token has arrived, and the page waits
  // for that token (handleSubmit) so the backend knows right away too
  if (me.adultConfirmed && !saving) return <Navigate to="/discovery" replace />;

  // Today, as "YYYY-MM-DD", so the date box can't pick a day in the future
  const today = new Date().toLocaleDateString("en-CA");

  // Runs when the form is sent (Continue, or Enter)
  async function handleSubmit(event) {
    event.preventDefault();
    if (saving) return;
    const age = ageOn(birthday);
    if (age === null) {
      // the box is empty, or it isn't a real date: say so, and put the cursor back in it (WCAG)
      setError(birthday === "" ? "Enter your date of birth." : "Enter a real date of birth.");
      document.getElementById("birthday")?.focus();
      return;
    }
    if (age < youngestAge) {
      // this tab remembers it (never the date), so the page doesn't just ask again
      rememberAgeRefused();
      setTooYoung(true);
      return;
    }
    setSaving(true);
    setError("");
    setMessage("");
    try {
      // saved with the login (never the birthday), then on to the site. RequireLogin sends a
      // new account to the welcome guide from there
      await markConfirmedAdult();
      navigate("/discovery", { replace: true });
    } catch {
      // the date was fine, so this goes in the status line, not the box's red message
      setMessage("Couldn't save that. Check your internet and try again.");
      setSaving(false);
    }
  }

  // "Delete my account": the account and everything in it, like on the Settings page
  async function handleDelete() {
    if (!window.confirm("Delete your ScoutSearch account and everything in it? This can't be undone.")) return;
    const id = loggedInId();
    try {
      await api("/account", { method: "DELETE", asUser: id });
    } catch {
      setMessage("Couldn't delete your account right now. Please try again in a minute.");
      return;
    }
    forgetAccountCopies(id);
    await markLoggedOut();
    navigate("/", { replace: true });
  }

  async function handleLogOut() {
    await markLoggedOut();
    navigate("/", { replace: true });
  }

  return (
    // "about-site signup-site": the Sign up page's colors, fonts, and background
    <div className="about-site signup-site">
      {/* <title> is the name shown on the browser tab (WCAG), like Sign up's */}
      <title>Confirm your age | ScoutSearch</title>
      {/* <main> tells screen readers where the main content starts */}
      <main className="signup-main">
        <div className="signup-box">
          {!tooYoung ? (
            <>
              <h1 className="signup-title">Confirm your age</h1>
              <p className="signup-intro">
                ScoutSearch is for people {youngestAge} and older. Enter your date of birth to keep going.
                We only check it: we don't keep it.
              </p>
              {/* noValidate: our red message shows instead of the browser's bubbles */}
              <form onSubmit={handleSubmit} noValidate>
                {/* htmlFor connects the label to the box, so screen readers read it (WCAG) */}
                <label htmlFor="birthday" className="signup-label">Date of birth</label>
                {/* type="date" gives a date picker (and typing works too). autoComplete="bday"
                    lets the browser fill it in. max: no days in the future.
                    aria-invalid and aria-describedby: the red outline and message, read with the box */}
                <input
                  id="birthday"
                  name="birthday"
                  type="date"
                  autoComplete="bday"
                  required
                  max={today}
                  className="signup-input"
                  value={birthday}
                  onChange={(event) => {
                    setBirthday(event.target.value);
                    setError("");
                  }}
                  aria-invalid={Boolean(error)}
                  aria-describedby="birthday-error"
                />
                <p id="birthday-error" className="signup-field-error">{error}</p>
                {/* role="status": screen readers read it when it changes (if saving fails) */}
                <p className="signup-message" role="status">{message}</p>
                {/* aria-disabled (not disabled) keeps the button reachable with Tab while it saves */}
                <button type="submit" className="about-button signup-submit" aria-disabled={saving}>
                  {saving ? "Saving..." : "Continue"}
                </button>
              </form>
              <button type="button" className="signup-secondary-button" onClick={handleLogOut}>
                Log out
              </button>
            </>
          ) : (
            <>
              {/* tabIndex={-1}: the code can focus it (useEffect above) without it being a Tab stop */}
              <h1 className="signup-title" ref={headingRef} tabIndex={-1}>
                ScoutSearch is for people {youngestAge} and older
              </h1>
              <p className="signup-intro">
                Sorry: you have to be {youngestAge} or older to use ScoutSearch. You can delete your account
                and everything in it now, or log out.
              </p>
              {/* role="status": screen readers read it when it changes (if delete can't be done) */}
              <p className="signup-message" role="status">{message}</p>
              <button type="button" className="about-button signup-submit" onClick={handleDelete}>
                Delete my account
              </button>
              <button type="button" className="signup-secondary-button" onClick={handleLogOut}>
                Log out
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}

// "export default" lets other files import ConfirmAge (App.jsx does this)
export default ConfirmAge;

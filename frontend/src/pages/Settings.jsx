// Settings.jsx is the Settings page (yoursite.com/settings).
// You get here from the dropdown under your circle in the top bar.
// It has a column of tabs on the left. Clicking one shows its box on the right:
//   Account          a link to My info (or Company profile, for employers). Logging in
//                    is Google only, so there's no password to change here
// (There used to be a "Preferences" tab too. It only said "Coming soon", and
// My info's "What I'm looking for" card already does that job.)
//   Appearance       light or dark, the site's colors, and heading style
//   Privacy & data   "Your data": Download my data, Delete my account
//                    (backend/src/account.ts)
//   Accessibility    font, text size, contrast, spacing, motion, ...
// Appearance and Accessibility work right away, on every page. The choices
// are saved in this browser (see settings.js).
// (The Privacy tab used to have "Who can see your profile" and on/off choices
// for what your profile showed, and messages from job listers. They never did
// anything, and once the public Profile page, Network, and Messages were taken
// out in 2026-11, there was nothing left for them to change, so they went too)
// The styles for this page are in index.css, under "Settings page".

// useState lets the page remember a value and redraw itself when it changes.
// useRef keeps a reference to something on the screen (here: the tabs),
// so the code can move the keyboard focus to them.
import { useRef, useState } from 'react';
// useLocation tells the page what the web address is, including the "#..." at the end.
// useNavigate lets the page change the web address.
// Link makes a clickable link to another page of our site (the Account tab's "My info").
import { Link, useLocation, useNavigate } from 'react-router';
// NavBar is the bar across the top of the page (components/NavBar.jsx).
import NavBar from '../components/NavBar.jsx';
// The code that saves the choices and puts them into effect (settings.js)
import { applySettings, defaultSettings, loadSettings, saveSettings } from '../settings.js';
// useTheme reads and changes Light / Dark / System (theme.js). It's the same
// choice as the sun/moon button in the top bar, so both always agree
import { useTheme } from '../theme.js';
// api() talks to our backend (api.js). The "Your data" buttons use it
import { api } from '../api.js';
// Employer settings reference the company profile and listings instead of school details.
import { useMyAccount } from '../data/my-account.js';
// Whose account this is, and how to log out after deleting it (login-status.js)
import { forgetAccountCopies, loggedInId, markLoggedOut } from '../login-status.js';

// ---------- The tabs ----------
// The "id" is also the end of the web address: yoursite.com/settings#privacy
// opens the Privacy & data tab, so a link or bookmark can open a tab directly.
const tabs = [
    { id: 'account', label: 'Account' },
    { id: 'appearance', label: 'Appearance' },
    { id: 'privacy', label: 'Privacy & data' },
    { id: 'accessibility', label: 'Accessibility' },
];

// Which settings each tab's "Reset" button puts back to normal
// (The Privacy tab has nothing to reset anymore, see the top of this file)
const appearanceSettings = ['palette', 'headings'];
const accessibilitySettings = ['font', 'textSize', 'highContrast', 'textSpacing', 'underlineLinks', 'reduceMotion', 'strongFocus'];

// ---------- Pieces of the page ----------

// A group of choices where you pick ONE (radio buttons), like "Color theme".
// props.options is the list of choices, props.value is the one that's picked,
// and props.onChange runs with the new value when another one is picked.
// <fieldset> and <legend> group them under one title, which screen readers
// read along with each choice (WCAG)
function ChoiceGroup(props) {
    return (
        <fieldset className="settings-group">
            <legend className="settings-legend">{props.legend}</legend>
            {props.hint && <p className="settings-hint">{props.hint}</p>}
            <div className="settings-choices">
                {props.options.map((option) => (
                    // The whole box is the label, so clicking anywhere on it picks it
                    <label key={option.value} className="settings-choice">
                        {/* Radio buttons with the same "name" are one group:
                            picking one un-picks the others */}
                        <input
                            type="radio"
                            name={props.name}
                            value={option.value}
                            checked={props.value === option.value}
                            onChange={() => props.onChange(option.value)}
                        />
                        {/* The two-color circle, only on the Color theme choices.
                            It's decoration, since the name says the same thing */}
                        {option.swatch && (
                            <span className={'settings-swatch settings-swatch-' + option.value} aria-hidden="true"></span>
                        )}
                        <span className="settings-choice-text">
                            <span className="settings-choice-label">{option.label}</span>
                            {option.description && (
                                <span className="settings-choice-description">{option.description}</span>
                            )}
                        </span>
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

// One on/off choice (a checkbox), like "High contrast".
// props.checked is true when it's on. props.onChange runs with true or false
function Toggle(props) {
    return (
        <label className="settings-choice">
            <input
                type="checkbox"
                checked={props.checked}
                onChange={(event) => props.onChange(event.target.checked)}
            />
            <span className="settings-choice-text">
                <span className="settings-choice-label">{props.label}</span>
                <span className="settings-choice-description">{props.description}</span>
            </span>
        </label>
    );
}

// Settings is the whole page. It puts the pieces above together.
function Settings() {
    const { role } = useMyAccount();
    const isEmployer = role === 'employer';
    // All the choices, read from the browser when the page opens.
    // (Passing loadSettings without () means "only read them the first time")
    const [settings, setSettings] = useState(loadSettings);

    // The message next to a Reset button, or after "Download my data"
    const [message, setMessage] = useState('');

    // Light / Dark / System (see theme.js)
    const { theme, setTheme } = useTheme();

    // The tab buttons, so the arrow keys can move the keyboard focus between them
    const tabRefs = useRef([]);

    // true while the text size slider is being dragged with a mouse or finger
    // (see the slider below). A ref, because changing it shouldn't redraw the page
    const draggingSlider = useRef(false);

    const location = useLocation();
    const navigate = useNavigate();

    // Which tab is open comes from the end of the web address.
    // "#privacy".slice(1) is "privacy". If it isn't one of the tabs (or there's
    // nothing there), the Account tab is open
    const hashId = location.hash.slice(1);
    const activeTab = tabs.some((tab) => tab.id === hashId) ? hashId : 'account';

    // Opens a tab by changing the end of the web address.
    // "replace" means switching tabs doesn't fill up the Back button's history
    function openTab(id) {
        setMessage('');
        navigate({ hash: '#' + id }, { replace: true });
    }

    // The arrow keys move between tabs, like they do in tabs on a computer.
    // Home and End jump to the first and last tab (WCAG)
    function handleTabKeyDown(event, index) {
        let next = null;
        if (event.key === 'ArrowDown' || event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
        if (event.key === 'Home') next = 0;
        if (event.key === 'End') next = tabs.length - 1;
        // Any other key: do nothing special
        if (next === null) return;

        // Stops the arrow keys from also scrolling the page
        event.preventDefault();
        openTab(tabs[next].id);
        tabRefs.current[next].focus();
    }

    // Changes one choice, then saves all of them and puts them into effect.
    // [name]: value means "the setting called whatever is in name", so
    // changeSetting('palette', 'mint') sets settings.palette to 'mint'.
    // It starts from loadSettings() (what's saved right now), not from this
    // page's copy: if you changed something in another tab, this page's copy
    // is old, and saving it would quietly undo that change
    function changeSetting(name, value) {
        const newSettings = { ...loadSettings(), [name]: value };
        setSettings(newSettings);
        saveSettings(newSettings);
        applySettings(newSettings);
        setMessage('');
    }

    // "Download my data": everything your account has saved (backend/src/account.ts),
    // plus this browser's settings, as one file. A Blob is a file made in the browser,
    // and a link with "download" saves it instead of opening it
    async function downloadData() {
        setMessage('Getting your data...');
        try {
            const data = await api('/account/export');
            const file = new Blob([JSON.stringify({ ...data, settings_in_this_browser: loadSettings() }, null, 2)], { type: 'application/json' });
            const name = 'scoutsearch-data-' + new Date().toISOString().slice(0, 10) + '.json';
            const link = document.createElement('a');
            link.href = URL.createObjectURL(file);
            link.download = name;
            link.click();
            URL.revokeObjectURL(link.href);
            setMessage('Downloaded ' + name + '.');
        } catch (error) {
            setMessage("Couldn't get your data: " + error.message);
        }
    }

    // "Delete my account": after checking (it can't be undone), deletes the account and
    // everything saved with it, removes this browser's copies too, then logs out
    async function deleteAccount() {
        const contents = isEmployer ? 'your company profile and job listings' : 'your details, tracker, and resumes';
        if (!window.confirm('Delete your account and everything saved with it (' + contents + ')? This can’t be undone.')) return;
        const id = loggedInId();
        setMessage('Deleting your account...');
        try {
            // asUser: only if this browser's login is still that account (api.js)
            await api('/account', { method: 'DELETE', asUser: id });
        } catch (error) {
            setMessage("Couldn't delete your account: " + error.message);
            return;
        }
        // this browser's copies of your things are saved under your account id ("...:<id>")
        forgetAccountCopies(id);
        await markLoggedOut();
        navigate('/about', { replace: true });
    }

    // Puts the listed settings back to how they started
    // (starting from what's saved right now, for the same reason as changeSetting)
    function resetSettings(names) {
        const newSettings = { ...loadSettings() };
        names.forEach((name) => {
            newSettings[name] = defaultSettings[name];
        });
        setSettings(newSettings);
        saveSettings(newSettings);
        applySettings(newSettings);
        setMessage('Back to the defaults.');
    }

    return (
        <>
            {/* <title> is the name shown on the browser tab (WCAG) */}
            <title>Settings | ScoutSearch</title>
            <NavBar />

            <main className="settings-page">
                <h1 className="settings-title">Settings</h1>

                <div className="settings-layout">
                    {/* The column of tabs. role="tablist" and role="tab" tell screen
                        readers these are tabs, so they say "tab, 3 of 4" (WCAG).
                        Only the open tab is a Tab-key stop (tabIndex 0); the arrow
                        keys move between the others (tabIndex -1) */}
                    <div className="settings-tabs" role="tablist" aria-label="Settings sections" aria-orientation="vertical">
                        {tabs.map((tab, index) => (
                            <button
                                key={tab.id}
                                type="button"
                                role="tab"
                                id={'settings-tab-' + tab.id}
                                aria-selected={activeTab === tab.id}
                                aria-controls={'settings-panel-' + tab.id}
                                tabIndex={activeTab === tab.id ? 0 : -1}
                                className="settings-tab"
                                // Saves this button in the list, so handleTabKeyDown can focus it
                                ref={(element) => { tabRefs.current[index] = element; }}
                                onClick={() => openTab(tab.id)}
                                onKeyDown={(event) => handleTabKeyDown(event, index)}
                            >
                                {tab.label}
                            </button>
                        ))}
                    </div>

                    {/* The boxes, one per tab. Every box is always on the page, but
                        "hidden" hides all but the open one. role="tabpanel" and
                        aria-labelledby connect each box to its tab (WCAG) */}
                    <div>
                        {/* ----- Account ----- */}
                        <section
                            id="settings-panel-account"
                            role="tabpanel"
                            aria-labelledby="settings-tab-account"
                            hidden={activeTab !== 'account'}
                            className="settings-panel"
                        >
                            <h2 className="settings-panel-title">Account</h2>
                            {/* This tab used to only say "Coming soon", so the dropdown's
                                link here was a dead end. Now it sends you to the page
                                where you really can change those things */}
                            {isEmployer ? (
                                <>
                                    <p className="settings-text">Manage your organization’s details from Company profile.</p>
                                    <Link to="/employer/company" className="settings-button settings-edit-profile-link">Go to Company profile</Link>
                                </>
                            ) : role === 'student' && (
                                <>
                                    <p className="settings-text">Your name, school, major, and what you're looking for are on My info. Only you see them.</p>
                                    <Link to="/my-info" className="settings-button settings-edit-profile-link">Go to My info</Link>
                                </>
                            )}

                            {/* (There used to be a "Change password" form here. ScoutSearch
                                uses Google sign-in only since 2026-12-05, so there are no
                                passwords to change: your Google account handles that) */}
                            <div className="settings-group">
                                <h3 className="settings-legend">Email and password</h3>
                                <p className="settings-text">
                                    You log in with Google, so your email and password are your Google account's.
                                    Change them in your Google account.
                                </p>
                            </div>
                        </section>

                        {/* ----- Appearance ----- */}
                        <section
                            id="settings-panel-appearance"
                            role="tabpanel"
                            aria-labelledby="settings-tab-appearance"
                            hidden={activeTab !== 'appearance'}
                            className="settings-panel"
                        >
                            <h2 className="settings-panel-title">Appearance</h2>
                            <p className="settings-text">Change how ScoutSearch looks. Changes show up right away, on every page.</p>

                            {/* The same choice as the sun/moon button in the top bar */}
                            <ChoiceGroup
                                legend="Light or dark"
                                name="theme"
                                value={theme}
                                onChange={(value) => {
                                    setTheme(value);
                                    setMessage('');
                                }}
                                options={[
                                    { value: 'light', label: 'Light', description: 'Always light' },
                                    { value: 'dark', label: 'Dark', description: 'Always dark' },
                                    { value: 'system', label: 'System', description: 'Match your device' },
                                ]}
                            />

                            <ChoiceGroup
                                legend="Colors"
                                name="palette"
                                value={settings.palette}
                                onChange={(value) => changeSetting('palette', value)}
                                options={[
                                    { value: 'blue', label: 'Blue', description: 'The normal look', swatch: true },
                                    { value: 'mint', label: 'Mint', description: 'Soft green-blue', swatch: true },
                                    { value: 'lavender', label: 'Lavender', description: 'Soft purple-blue', swatch: true },
                                ]}
                            />

                            <ChoiceGroup
                                legend="Heading style"
                                hint="The font used for the big titles on each page."
                                name="headings"
                                value={settings.headings}
                                onChange={(value) => changeSetting('headings', value)}
                                options={[
                                    { value: 'classic', label: 'Classic', description: 'The same font as the text' },
                                    { value: 'sign', label: 'Road sign', description: 'Bold, like highway signs' },
                                ]}
                            />

                            <div className="settings-footer">
                                {/* Puts the colors and headings back, and Light or dark back to System */}
                                <button
                                    type="button"
                                    className="settings-button"
                                    onClick={() => {
                                        setTheme('system');
                                        resetSettings(appearanceSettings);
                                    }}
                                >
                                    Reset appearance
                                </button>
                                {/* role="status" makes screen readers read the message out loud (WCAG) */}
                                <p role="status" className="settings-message">{activeTab === 'appearance' ? message : ''}</p>
                            </div>
                        </section>

                        {/* ----- Privacy & data ----- */}
                        <section
                            id="settings-panel-privacy"
                            role="tabpanel"
                            aria-labelledby="settings-tab-privacy"
                            hidden={activeTab !== 'privacy'}
                            className="settings-panel"
                        >
                            <h2 className="settings-panel-title">Privacy &amp; data</h2>
                            {/* Says plainly who sees what, now that nothing on ScoutSearch is
                                shown to anyone else (see the top of this file) */}
                            <p className="settings-text">
                                Your details, tracker, and resumes are private: only you can see them. ScoutSearch has no
                                public profiles, posts, or messages.
                            </p>

                            {/* Your data: a copy of everything saved with your account, or
                                delete it all (the Privacy Policy's "Your rights" points here) */}
                            <div className="settings-group">
                                <h3 className="settings-legend">Your data</h3>
                                <p className="settings-hint">
                                    {isEmployer
                                        ? 'Your download includes your company profile, job listings, and reports you filed. Deleting your account also removes your listings. '
                                        : 'Get a copy of everything ScoutSearch has saved about you, or delete your account and everything saved with it. '}
                                    See the <Link to="/privacy-policy">Privacy Policy</Link>.
                                </p>
                                <div className="settings-footer">
                                    <button type="button" className="settings-button" onClick={downloadData}>
                                        Download my data
                                    </button>
                                    <button type="button" className="settings-button settings-button-danger" onClick={deleteAccount}>
                                        Delete my account
                                    </button>
                                </div>
                            </div>

                            {/* What Download and Delete say ("Deleting your account...").
                                role="status" reads it out (WCAG). (A "Reset privacy" button
                                sat here too, until the privacy choices were taken out) */}
                            <div className="settings-footer">
                                <p role="status" className="settings-message">{activeTab === 'privacy' ? message : ''}</p>
                            </div>
                        </section>

                        {/* ----- Accessibility ----- */}
                        <section
                            id="settings-panel-accessibility"
                            role="tabpanel"
                            aria-labelledby="settings-tab-accessibility"
                            hidden={activeTab !== 'accessibility'}
                            className="settings-panel"
                        >
                            <h2 className="settings-panel-title">Accessibility</h2>
                            <p className="settings-text">Make ScoutSearch easier to see, read, and use. Changes show up right away, on every page.</p>

                            <ChoiceGroup
                                legend="Font"
                                name="font"
                                value={settings.font}
                                onChange={(value) => changeSetting('font', value)}
                                options={[
                                    { value: 'default', label: 'Default', description: "The site's normal fonts" },
                                    { value: 'readable', label: 'Easy to read', description: 'Atkinson Hyperlegible, made for low vision' },
                                    { value: 'wide', label: 'Wide letters', description: 'Verdana, with roomy letters' },
                                ]}
                            />

                            {/* Text size: a slider you drag left (smaller) or right (bigger).
                                The <label> is its title, and htmlFor ties it to the slider,
                                so screen readers say "Text size" when they reach it (WCAG) */}
                            <div className="settings-group">
                                <label htmlFor="settings-text-size" className="settings-legend">Text size</label>
                                <p id="settings-text-size-hint" className="settings-hint">
                                    Drag the slider, or use the arrow keys, to make the text and everything around it bigger.
                                </p>
                                <div className="settings-slider-row">
                                    {/* A small "A" and a big "A" at each end, showing which way is bigger.
                                        They're decoration, so screen readers skip them (WCAG) */}
                                    <span className="settings-slider-small-a" aria-hidden="true">A</span>
                                    {/* type="range" is the browser's own slider, so it already works
                                        with the mouse, a finger, and the arrow keys.
                                        min/max/step: from 100% to 150%, 1% at a time, so you can pick any size in between.
                                        aria-valuetext makes screen readers say "125%", not just "125" (WCAG) */}
                                    <input
                                        type="range"
                                        id="settings-text-size"
                                        className="settings-slider"
                                        min="100"
                                        max="150"
                                        step="1"
                                        value={settings.textSize}
                                        aria-describedby="settings-text-size-hint"
                                        aria-valuetext={settings.textSize + '%'}
                                        // How far along the knob is: 0 at 100%, 1 at 150%.
                                        // index.css uses it to color the track blue up to the knob.
                                        // (This is the only style set in JSX, because it changes
                                        // as you drag. The look itself stays in index.css)
                                        style={{ '--slider-fill': (settings.textSize - 100) / 50 }}
                                        // While you drag with a mouse or finger, only the number next to
                                        // the slider changes. (The slider grows with the page, so changing
                                        // the size mid-drag would make it jump around under the mouse.)
                                        // Anything else (arrow keys, or a screen reader's swipe up or down,
                                        // which sends no mouse or key events at all) puts the new size into
                                        // effect right away. Number() turns the slider's text "125" into 125
                                        onPointerDown={() => { draggingSlider.current = true; }}
                                        onChange={(event) => {
                                            if (draggingSlider.current) {
                                                setSettings({ ...settings, textSize: Number(event.target.value) });
                                            } else {
                                                changeSetting('textSize', Number(event.target.value));
                                            }
                                        }}
                                        // When you let go, the new size is saved and put into effect.
                                        // onBlur (leaving the slider) is a backup, in case the mouse was let go somewhere else
                                        onPointerUp={(event) => { draggingSlider.current = false; changeSetting('textSize', Number(event.target.value)); }}
                                        onPointerCancel={() => { draggingSlider.current = false; }}
                                        onBlur={(event) => { draggingSlider.current = false; changeSetting('textSize', Number(event.target.value)); }}
                                    />
                                    <span className="settings-slider-big-a" aria-hidden="true">A</span>
                                    {/* The size it's on now, like "125%" */}
                                    <span className="settings-slider-value">{settings.textSize}%</span>
                                </div>
                            </div>

                            <fieldset className="settings-group">
                                <legend className="settings-legend">Reading and seeing</legend>
                                <div className="settings-choices">
                                    <Toggle label="High contrast" description="Darker text and lines that stand out more" checked={settings.highContrast} onChange={(value) => changeSetting('highContrast', value)} />
                                    <Toggle label="More text spacing" description="More room between lines, letters, and words" checked={settings.textSpacing} onChange={(value) => changeSetting('textSpacing', value)} />
                                    <Toggle label="Underline links" description="So links don't rely on color alone" checked={settings.underlineLinks} onChange={(value) => changeSetting('underlineLinks', value)} />
                                </div>
                            </fieldset>

                            <fieldset className="settings-group">
                                <legend className="settings-legend">Motion and keyboard</legend>
                                <div className="settings-choices">
                                    <Toggle label="Reduce motion" description="Turn off animations and fades" checked={settings.reduceMotion} onChange={(value) => changeSetting('reduceMotion', value)} />
                                    <Toggle label="Stronger keyboard outline" description="A thicker outline around what the Tab key reached" checked={settings.strongFocus} onChange={(value) => changeSetting('strongFocus', value)} />
                                </div>
                            </fieldset>

                            <div className="settings-footer">
                                <button type="button" className="settings-button" onClick={() => resetSettings(accessibilitySettings)}>
                                    Reset accessibility
                                </button>
                                <p role="status" className="settings-message">{activeTab === 'accessibility' ? message : ''}</p>
                            </div>
                        </section>
                    </div>
                </div>
            </main>
        </>
    )
}

// Lets App.jsx import this page.
export default Settings

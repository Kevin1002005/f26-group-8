// CompanyProfile.jsx is the Company profile page (yoursite.com/employer/company).
// An employer fills in who their organization is. Our team uses it to check
// the organization is real, and students see parts of it next to its listings.
// Each box says who sees it:
//   "Shown to students"           name, website (only its name, like bakery.com),
//                                 About, and headquarters
//   "Only ScoutSearch sees this"  industry, company size, your name, business email, phone
// Once the organization is verified, its name and website are locked (the
// server refuses changes; our team can change them). While the account is
// paused by our team, the whole page is read-only.
// It's saved to the account (GET and PUT /api/employer/company, through
// data/employer-company.js). It sits inside EmployerLayout.jsx, which draws the
// top bar, the section menu, and the status banner around it.
// The styles for this page are in index.css, under "Employer pages: company profile".

// useState remembers the boxes and messages. useEffect loads the profile when
// the page opens. useRef keeps the form, so the code can focus a box
import { useEffect, useRef, useState } from 'react';
// Loading and saving the company profile, the size choices, the most letters
// per box, and the team's contact email (data/employer-company.js)
import {
    companyMost,
    companySizes,
    emptyCompany,
    loadCompany,
    saveCompany,
    teamEmail,
    websiteName,
} from '../../data/employer-company.js';
// The account's status, and asking for it again after a save (data/my-account.js)
import { reloadMyAccount, useMyAccount } from '../../data/my-account.js';
// Whose account it is, read before waiting for the server (login-status.js)
import { loggedInId } from '../../login-status.js';

// ---------- The boxes ----------
// One item per box, in the order they show. "name" is the backend's name for it.
//   who      'students' (shown to students) or 'us' (only ScoutSearch sees it)
//   group    which part of the form it's in (see groups below)
//   kind     'textarea' (several lines), 'select' (a list to pick from), or a normal box
//   locks    true if it can't change once the organization is verified
const fields = [
    {
        name: 'company_name', label: 'Organization name', who: 'students', group: 'organization',
        required: true, locks: true, autoComplete: 'organization',
        hint: 'The name on your listings.',
    },
    {
        name: 'website', label: 'Website', who: 'students', group: 'organization',
        required: true, locks: true, autoComplete: 'url', inputMode: 'url',
        hint: 'A page that shows your organization: your own site, or its Google Maps, Yelp, or campus department page. "bakery.com" works too. Students see only the site\'s name.',
    },
    {
        name: 'description', label: 'About', who: 'students', group: 'organization', kind: 'textarea',
        hint: 'A few sentences about what your organization does.',
    },
    {
        name: 'headquarters', label: 'Headquarters', who: 'students', group: 'organization',
        autoComplete: 'address-level2',
        hint: 'City and state, like Boston, MA.',
    },
    {
        name: 'industry', label: 'Industry', who: 'us', group: 'organization',
        hint: 'Like food service, health care, or software.',
    },
    {
        name: 'company_size', label: 'Size', who: 'us', group: 'organization', kind: 'select',
        hint: 'About how many people work there.',
    },
    {
        name: 'contact_name', label: 'Your name', who: 'us', group: 'contact', autoComplete: 'name',
        hint: 'Who our team talks to about this account.',
    },
    {
        name: 'business_email', label: 'Business email (optional)', who: 'us', group: 'contact',
        type: 'email', autoComplete: 'email',
        hint: "A work email, if you have one. It isn't checked, so our team also uses the email you log in with.",
    },
    {
        name: 'contact_phone', label: 'Phone (optional)', who: 'us', group: 'contact',
        type: 'tel', autoComplete: 'tel',
        hint: 'In case our team needs to call you.',
    },
];

// The two parts of the form, each a <fieldset> with a title (<legend>)
const groups = [
    { id: 'organization', title: 'Your organization' },
    { id: 'contact', title: 'How our team reaches you' },
];

// The words on each box's tag
const tagWords = {
    students: 'Shown to students',
    us: 'Only ScoutSearch sees this',
};

// A phone number: 7 to 30 numbers, spaces, and + ( ) . - (the database's own rule)
const phonePattern = /^[0-9+(). -]{7,30}$/;

// The id of a box on the page: "company_name" -> "company-company-name"
function boxId(name) {
    return 'company-' + name.replaceAll('_', '-');
}

// Checks the boxes before saving, the same way the server will.
// Gives back { boxName: 'the red message' } for each box with a problem.
// form is the <form>, so the email box can use the browser's own email check
function findProblems(values, form) {
    const problems = {};
    const name = values.company_name.trim();
    if (name === '') problems.company_name = "Enter your organization's name.";
    else if (Array.from(name).length > companyMost.company_name) problems.company_name = `Use ${companyMost.company_name} letters or fewer.`;

    const website = values.website.trim();
    if (website === '') {
        problems.website = 'Enter a page that shows your organization.';
    } else if (/^http:\/\//i.test(website)) {
        problems.website = 'Use a secure address (https://), or leave the start off, like bakery.com.';
    } else if (!websiteName(website).includes('.')) {
        problems.website = 'Enter a web address, like bakery.com.';
    }

    // validity.typeMismatch is true when a type="email" box doesn't look like an email
    if (values.business_email.trim() !== '' && form.elements.business_email?.validity.typeMismatch) {
        problems.business_email = 'Enter an email address like name@example.com.';
    }
    if (values.contact_phone.trim() !== '' && !phonePattern.test(values.contact_phone.trim())) {
        problems.contact_phone = 'Use 7 to 30 numbers and spaces (+ ( ) . and - are fine too).';
    }
    return problems;
}

// ---------- The whole page ----------
function CompanyProfile() {
    const account = useMyAccount();

    // 'loading' (asking the server), 'ready', or 'error' (couldn't load it)
    const [loadState, setLoadState] = useState('loading');
    // Why it couldn't load (shown with Try again)
    const [loadMessage, setLoadMessage] = useState('');
    // Goes up by one each time Try again is pressed, which loads it again (see the useEffect)
    const [tries, setTries] = useState(0);
    // What's in the boxes
    const [values, setValues] = useState(emptyCompany);
    // The employer status the server sent with the profile ('awaiting', 'verified', ...)
    const [loadedStatus, setLoadedStatus] = useState(null);
    // The red messages next to the boxes ({} = nothing wrong)
    const [errors, setErrors] = useState({});
    // The message next to Save ("Saved.", or why not)
    const [message, setMessage] = useState('');
    // true while saving, so Save can't be pressed twice
    const [saving, setSaving] = useState(false);
    // The form, so the code can put the focus in a box
    const formRef = useRef(null);

    // Load the profile when the page opens (and again after Try again)
    useEffect(() => {
        // "active" turns false if you leave the page before the server answers
        let active = true;
        loadCompany()
            .then((answer) => {
                if (!active) return;
                setValues(answer.company);
                setLoadedStatus(answer.status);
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
    }, [tries]);

    // The status to go by: the newest one we have. useMyAccount asks the server
    // each time an employer page opens (EmployerLayout.jsx), so it wins once it's in
    const status = account.state === 'ready' ? account.employerStatus : (loadedStatus ?? account.employerStatus);
    // Paused by our team: nothing can change
    const readOnly = status === 'suspended';
    // Verified: the name and website can't change here
    const locked = status === 'verified';

    // Changes one box, and takes its red message and the old "Saved." away
    function change(name, value) {
        setValues({ ...values, [name]: value });
        setErrors({ ...errors, [name]: '' });
        setMessage('');
    }

    // Puts the focus in the first box (in the page's order) that has a problem,
    // so screen readers read its red message (WCAG)
    function focusFirstProblem(problems) {
        const first = fields.find((field) => problems[field.name]);
        if (first) document.getElementById(boxId(first.name))?.focus();
    }

    // "Save company profile"
    async function handleSubmit(event) {
        // Normally sending a form reloads the whole page. This stops that
        event.preventDefault();
        if (saving || readOnly) return;

        const problems = findProblems(values, formRef.current);
        setErrors(problems);
        setMessage('');
        if (Object.keys(problems).length > 0) {
            focusFirstProblem(problems);
            return;
        }

        setSaving(true);
        // whose: read now, before waiting for the server
        const accountId = loggedInId();
        try {
            const saved = await saveCompany(values, accountId);
            setValues(saved);
            setMessage(status === 'verified' ? 'Saved.' : 'Saved. Our team uses it to check your organization.');
            // The name may have changed: the top bar's menu and the banner show it
            if (saved.company_name !== account.companyName) reloadMyAccount();
        } catch (error) {
            const field = error.body?.field;
            if (field && field in emptyCompany) {
                // The server said which box: put its message there
                const problems = { [field]: error.message };
                setErrors(problems);
                focusFirstProblem(problems);
            } else if (error.status === 403) {
                // The account can't make changes right now (paused): ask for
                // the newest status, so the banner says why
                setMessage("Couldn't save: " + error.message);
                reloadMyAccount();
            } else {
                setMessage("Couldn't save your company profile: " + error.message);
            }
        }
        setSaving(false);
    }

    // The "Posted by ..." line in the preview, and the facts under it
    const shownName = values.company_name.trim() || 'Your organization';
    const facts = [websiteName(values.website), values.headquarters.trim()].filter(Boolean).join(' · ');

    // One box: its label (with the "who sees it" tag), hint, the box, and its red message
    function renderField(field) {
        const id = boxId(field.name);
        const isLocked = readOnly || (locked && field.locks);
        const error = errors[field.name] ?? '';
        // aria-describedby: screen readers read the hint, the lock note, and the
        // red message along with the box (WCAG)
        const describedBy = [id + '-hint', isLocked && !readOnly ? id + '-locked' : '', id + '-error'].filter(Boolean).join(' ');
        const common = {
            id: id,
            name: field.name,
            value: values[field.name],
            onChange: (event) => change(field.name, event.target.value),
            readOnly: isLocked,
            'aria-invalid': Boolean(error),
            'aria-describedby': describedBy,
            className: 'employer-company-input',
        };

        // The box itself: a list to pick from, several lines, or one line
        let box;
        if (field.kind === 'select' && !isLocked) {
            box = (
                <select {...common} className="employer-company-input employer-company-select">
                    <option value="">Choose one</option>
                    {companySizes.map((size) => (
                        <option key={size.value} value={size.value}>{size.label}</option>
                    ))}
                </select>
            );
        } else if (field.kind === 'select') {
            // A list can't be read-only, so a read-only page shows the words in a plain box
            const picked = companySizes.find((size) => size.value === values[field.name]);
            box = <input {...common} type="text" value={picked ? picked.label : ''} onChange={undefined} />;
        } else if (field.kind === 'textarea') {
            box = <textarea {...common} rows={5} maxLength={companyMost[field.name]} />;
        } else {
            box = (
                <input
                    {...common}
                    type={field.type ?? 'text'}
                    inputMode={field.inputMode}
                    autoComplete={field.autoComplete}
                    maxLength={companyMost[field.name]}
                />
            );
        }

        return (
            <div key={field.name} className="employer-company-field">
                {/* htmlFor connects the label to its box (WCAG). The tag is part of
                    the label, so screen readers hear who sees it too */}
                <label htmlFor={id} className="employer-company-label">
                    {field.label}
                    {field.required && <span className="sr-only"> (required)</span>}
                    {' '}
                    <span className={'employer-field-tag employer-field-tag-' + field.who}>{tagWords[field.who]}</span>
                </label>
                <p id={id + '-hint'} className="employer-company-hint">
                    {field.hint}
                    {/* About: how much room is left (Array.from counts an emoji as one letter) */}
                    {field.kind === 'textarea' && ` ${Array.from(values[field.name]).length} of ${companyMost[field.name]} letters.`}
                </p>
                {box}
                {/* Locked after verification: say why, and how to change it */}
                {isLocked && !readOnly && (
                    <p id={id + '-locked'} className="employer-company-locked">
                        Locked because your organization is verified. Ask us to change it
                        {teamEmail ? (
                            <>: <a href={'mailto:' + teamEmail}>{teamEmail}</a>.</>
                        ) : (
                            ' (contact the ScoutSearch team).'
                        )}
                    </p>
                )}
                {/* The red reason under the box. Empty when the box is fine */}
                <p id={id + '-error'} className="employer-field-error">{error}</p>
            </div>
        );
    }

    return (
        <>
            {/* The name on the browser tab (WCAG) */}
            <title>Company profile | ScoutSearch</title>
            {/* The page's one <h1> (WCAG) */}
            <h1 className="employer-page-title">Company profile</h1>
            <p className="employer-page-intro">
                Our team uses this to check your organization. Boxes marked "Shown to students" appear next to
                your listings; the rest only ScoutSearch sees.
            </p>

            {/* While loading: role="status" reads it out (WCAG) */}
            {loadState === 'loading' && (
                <p role="status" className="employer-company-status">Loading your company profile...</p>
            )}

            {/* Couldn't load it: say so, with a way to try again */}
            {loadState === 'error' && (
                <div className="employer-company-status">
                    <p role="alert">Couldn't load your company profile: {loadMessage}</p>
                    <button
                        type="button"
                        className="employer-other-button"
                        onClick={() => {
                            setLoadState('loading');
                            setTries(tries + 1);
                        }}
                    >
                        Try again
                    </button>
                </div>
            )}

            {loadState === 'ready' && (
                <>
                    {/* Paused by our team: say why nothing can be changed */}
                    {readOnly && (
                        <p className="employer-company-readonly">
                            Your account is paused, so your company profile can't be changed right now.
                        </p>
                    )}

                    {/* noValidate: our red messages show instead of the browser's bubbles */}
                    <form ref={formRef} onSubmit={handleSubmit} noValidate className="employer-company-form">
                        {/* Two parts, each with a title. <fieldset> and <legend> group
                            the boxes, and screen readers say the title with them (WCAG) */}
                        {groups.map((group) => (
                            <fieldset key={group.id} className="employer-company-group">
                                <legend className="employer-company-legend">{group.title}</legend>
                                {fields.filter((field) => field.group === group.id).map(renderField)}
                            </fieldset>
                        ))}

                        {/* Save, and the message next to it. A paused account has no Save */}
                        {!readOnly && (
                            <div className="employer-company-actions">
                                {/* aria-disabled (not "disabled") keeps the button reachable
                                    with Tab while it saves; handleSubmit ignores clicks meanwhile */}
                                <button type="submit" className="employer-main-button" aria-disabled={saving}>
                                    {saving ? 'Saving...' : 'Save company profile'}
                                </button>
                                {/* role="status" reads the message out (WCAG) */}
                                <p role="status" className="employer-company-message">{message}</p>
                            </div>
                        )}
                    </form>

                    {/* How the "Posted by" line will look on a listing, with what's
                        typed right now. It's an example, so it's a plain box, not a link */}
                    <section className="employer-company-preview" aria-labelledby="employer-preview-title">
                        <h2 id="employer-preview-title" className="employer-company-preview-title">How students see you</h2>
                        <div className="employer-company-preview-card">
                            <p className="employer-company-preview-line">
                                Posted by <strong>{shownName}</strong> · Verified employer
                            </p>
                            {facts && <p className="employer-company-preview-facts">{facts}</p>}
                            {values.description.trim() && (
                                <p className="employer-company-preview-about">{values.description.trim()}</p>
                            )}
                        </div>
                        {status !== 'verified' && (
                            <p className="employer-company-hint">
                                "Verified employer" shows once our team has verified your organization.
                            </p>
                        )}
                    </section>
                </>
            )}
        </>
    );
}

// "export default" lets other files import CompanyProfile (App.jsx does this).
export default CompanyProfile;

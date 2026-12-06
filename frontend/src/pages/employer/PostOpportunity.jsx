// The posting form saves a small draft first and sends it for review only
// after the employer chooses to do so from the student preview.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useParams } from 'react-router';
import { accountKey, loggedInId } from '../../login-status.js';
import { listingFormBody, listingFormFields, listingFormSections, valuesFromListing } from '../../data/listing-form.js';
import { canManageListings, changeEmployerJob, loadEmployerJob, saveEmployerJob, useEmployerRead } from '../../data/employer-jobs.js';
import ListingPreview from './ListingPreview.jsx';

const moreFields = listingFormSections.flatMap((section) => section.optional ? section.fields.map((field) => field.name) : []);

// The typed copy belongs to this account and this listing in the current tab.
// Keeping only edited boxes lets a newer server copy fill the other boxes.
function draftKey(account, job) {
    return accountKey('scoutsearch-employer-listing-draft:' + (job?.id ?? 'new'), account);
}

function recoverDraft(key, baseline, version) {
    try {
        const saved = JSON.parse(sessionStorage.getItem(key));
        if (!saved?.fields || typeof saved.fields !== 'object') return null;
        const usable = {};
        for (const [name, value] of Object.entries(saved.fields)) {
            const field = listingFormFields.find((item) => item.name === name);
            if (!field) continue;
            if (field.kind === 'checks' && Array.isArray(value)) {
                usable[name] = field.choices.map((choice) => choice.value).filter((choice) => value.includes(choice));
            } else if (typeof value === 'string' && field.kind !== 'checks') {
                usable[name] = value;
            }
        }
        return { values: { ...baseline, ...usable }, older: saved.version !== version };
    } catch {
        return null;
    }
}

function keepDraft(key, fields, baseline, version) {
    try {
        const edits = listingFormBody(fields, baseline);
        if (!Object.keys(edits).length) {
            sessionStorage.removeItem(key);
            return;
        }
        const changed = Object.fromEntries(Object.keys(edits).map((name) => [name, fields[name]]));
        sessionStorage.setItem(key, JSON.stringify({ version, fields: changed }));
    } catch {
        // Browsers may block tab storage. The form can still save to the account.
    }
}

function discardDraft(key) {
    try {
        sessionStorage.removeItem(key);
    } catch {
        // Saving works even if this browser blocks tab storage.
    }
}

function labelFor(name) {
    return listingFormFields.find((field) => field.name === name)?.label;
}

function Field({ field, value, problem, change }) {
    const id = 'employer-post-' + field.name;
    const checkGroup = field.kind === 'checks';
    const long = ['checks', 'list', 'textarea'].includes(field.kind);
    const hint = field.hint || (field.kind === 'list' ? 'Put each item on its own line.' : '');
    const describedBy = [hint ? id + '-hint' : '', problem ? id + '-error' : ''].filter(Boolean).join(' ') || undefined;
    const common = {
        id,
        value,
        'aria-describedby': describedBy,
        'aria-invalid': problem ? true : undefined,
        required: field.required,
        onChange: (event) => change(field.name, event.target.value),
    };
    const label = field.label + (field.required ? ' (required)' : field.reviewRequired ? ' (required for review)' : '');

    if (checkGroup) {
        return (
            <fieldset className="employer-listing-field employer-listing-fieldset employer-listing-wide" aria-describedby={describedBy}>
                <legend>{label}</legend>
                {field.choices.map((choice, index) => (
                    <label className="employer-listing-check" key={choice.value}>
                        <input
                            id={index === 0 ? id : undefined}
                            type="checkbox"
                            checked={value.includes(choice.value)}
                            aria-invalid={problem ? true : undefined}
                            onChange={(event) => change(field.name, event.target.checked ? [...value, choice.value] : value.filter((item) => item !== choice.value))}
                        />
                        {choice.label}
                    </label>
                ))}
                {problem && <p id={id + '-error'} className="employer-field-error">{problem}</p>}
            </fieldset>
        );
    }

    const options = field.kind === 'boolean' ? [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }] : field.choices;
    return (
        <div className={'employer-listing-field' + (long ? ' employer-listing-wide' : '')}>
            <label htmlFor={id}>{label}</label>
            {hint && <small id={id + '-hint'}>{hint}</small>}
            {options ? (
                <select {...common}>
                    <option value="">Choose an option</option>
                    {options.map((option) => <option value={option.value} key={option.value}>{option.label}</option>)}
                </select>
            ) : long ? (
                <textarea {...common} maxLength={field.maxLength} rows={4} />
            ) : (
                <input
                    {...common} type={field.kind} maxLength={field.maxLength}
                    min={field.min} max={field.max} step={field.step} inputMode={field.inputMode}
                />
            )}
            {problem && <p id={id + '-error'} className="employer-field-error">{problem}</p>}
        </div>
    );
}

function FormSection({ section, fields, error, change }) {
    return (
        <section className="employer-listing-panel" id={'employer-fields-' + section.id} aria-labelledby={'employer-fields-heading-' + section.id}>
            <h2 id={'employer-fields-heading-' + section.id}>{section.title}</h2>
            <div className="employer-listing-body">
                {section.fields.map((field) => {
                    if (field.name === 'coop_term' && fields.type !== 'co-op' && !fields.coop_term) return null;
                    return (
                        <Field
                            key={field.name}
                            field={field}
                            value={fields[field.name]}
                            problem={error?.field === field.name ? error.message : ''}
                            change={change}
                        />
                    );
                })}
            </div>
        </section>
    );
}

function ListingEditor({ job: initialJob, headingDescribedBy, account }) {
    const navigate = useNavigate();
    const location = useLocation();
    const accountId = loggedInId();
    const [job, setJob] = useState(initialJob);
    const hasJob = Boolean(job);
    const title = hasJob ? 'Edit listing' : 'Post an opportunity';
    const key = draftKey(accountId, job);
    const baseline = valuesFromListing(job);
    const [recovered, setRecovered] = useState(() => recoverDraft(key, baseline, job?.version ?? null));
    const [fields, setFields] = useState(() => recovered?.values ?? baseline);
    const [problem, setProblem] = useState(() => location.state?.listingError ?? null);
    const [busy, setBusy] = useState(false);
    const [preview, setPreview] = useState(false);
    const closePreview = useCallback(() => setPreview(false), []);
    const [message, setMessage] = useState(() => location.state?.listingMessage ?? '');
    const details = useRef(null);
    const warning = useRef(null);
    const summary = useRef(null);

    const body = listingFormBody(fields, hasJob ? baseline : undefined);
    const editedLabels = Object.keys(body).filter((name) => name !== 'deadline').map(labelFor);
    const needsReviewWarning = ['open', 'paused'].includes(job?.status) && editedLabels.length > 0;
    const canSubmit = !hasJob || ['draft', 'rejected'].includes(job.status);
    const previewJob = { ...job, ...body };
    const problemLabel = labelFor(problem?.field);

    useEffect(() => {
        if (!problem) return;
        if (moreFields.includes(problem.field) && details.current) details.current.open = true;
        summary.current?.focus();
    }, [problem]);

    function change(name, value) {
        const next = { ...fields, [name]: value };
        setFields(next);
        if (name === problem?.field) setProblem(null);
        keepDraft(key, next, baseline, job?.version ?? null);
    }

    function focusField(event) {
        event.preventDefault();
        document.getElementById('employer-post-' + problem.field)?.focus();
    }

    async function save(sendForReview) {
        if (busy) return;
        if (!fields.title.trim()) {
            setProblem({ message: 'Enter a title for your opportunity.', field: 'title' });
            return;
        }
        if (!Object.keys(body).length && !sendForReview) {
            setMessage('There are no changes to save.');
            return;
        }

        setBusy(true);
        setProblem(null);
        setMessage(sendForReview ? 'Sending your listing for review…' : 'Saving your listing…');
        let savedJob = job;

        try {
            let sent = false;
            if (!hasJob || Object.keys(body).length > 0) {
                const answer = await saveEmployerJob(accountId, job, body);
                savedJob = answer.job;
                sent = answer.sent_for_review === true;
                discardDraft(key);
            }
            if (sendForReview && !sent) {
                await changeEmployerJob(accountId, savedJob.id, 'submit');
                sent = true;
            }
            if (!sent && !hasJob) {
                navigate('/employer/listings/' + encodeURIComponent(savedJob.id) + '/edit', {
                    replace: true,
                    state: { listingMessage: 'Draft saved. Preview it before you send it for review.' },
                });
            } else {
                navigate('/employer/listings', {
                    state: { listingMessage: sent ? 'Sent for review. It can go live after both checks are complete.' : 'Listing saved.' },
                });
            }
        } catch (error) {
            const nextProblem = { message: error.message, field: error.body?.field };
            if (!hasJob && savedJob) {
                // The draft is already on the server. Move to its editor so a retry
                // sends the same listing for review instead of creating a second copy.
                navigate('/employer/listings/' + encodeURIComponent(savedJob.id) + '/edit', {
                    replace: true,
                    state: { listingError: nextProblem, listingMessage: 'Your draft was saved.' },
                });
            } else if (savedJob && savedJob !== job) {
                // Keep the new server version when saving worked but submitting didn't.
                setJob(savedJob);
                setFields(valuesFromListing(savedJob));
                setRecovered(null);
                setMessage('Your draft was saved.');
                setProblem(nextProblem);
            } else {
                setMessage('');
                setProblem(nextProblem);
            }
        } finally {
            setBusy(false);
        }
    }

    function onSave(event) {
        event.preventDefault();
        if (needsReviewWarning) warning.current?.showModal();
        else save(false);
    }

    function submitPreview() {
        closePreview();
        save(true);
    }

    function discardUnsent() {
        discardDraft(key);
        setFields(baseline);
        setRecovered(null);
        setProblem(null);
        setMessage('Unsaved changes cleared.');
    }

    return (
        <div className="employer-listing-stack">
            <title>{title + ' | ScoutSearch'}</title>
            <header>
                <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>{title}</h1>
                <p className="employer-page-intro">Save a draft with just a title. Fill in the required details before you send it for review.</p>
            </header>
            {job?.review_note && <p className="employer-listing-warning"><strong>ScoutSearch’s note</strong> {job.review_note}</p>}
            {['open', 'paused'].includes(job?.status) && (
                <p className="employer-listing-warning">Changing anything other than the deadline sends the listing back for review.</p>
            )}
            {recovered && (
                <div className="employer-listing-actions">
                    <p>{recovered.older ? 'This tab’s unsaved changes started from a different version. Check them before saving.' : 'Unsaved changes from this tab were restored.'}</p>
                    <button type="button" className="employer-other-button" onClick={discardUnsent}>Discard unsaved changes</button>
                </div>
            )}
            {problem && (
                <section ref={summary} tabIndex={-1} role="alert" className="employer-listing-panel employer-listing-alert">
                    <h2>Check your listing</h2>
                    <p>
                        {problemLabel && (
                            <a href={'#employer-post-' + problem.field} onClick={focusField}>{problemLabel}</a>
                        )}
                        {problemLabel ? ' ' : ''}{problem.message}
                    </p>
                </section>
            )}
            <p role="status" className={message ? undefined : 'sr-only'}>{message}</p>

            <form className="employer-listing-form" onSubmit={onSave} noValidate>
                <fieldset disabled={busy} className="employer-listing-stack employer-listing-fieldset">
                    <legend className="sr-only">Opportunity details</legend>
                    {listingFormSections.filter((section) => !section.optional).map((section) => (
                        <FormSection key={section.id} section={section} fields={fields} error={problem} change={change} />
                    ))}
                    <details className="employer-listing-panel" ref={details}>
                        <summary>More details (optional)</summary>
                        <div className="employer-listing-stack">
                            {listingFormSections.filter((section) => section.optional).map((section) => (
                                <FormSection key={section.id} section={section} fields={fields} error={problem} change={change} />
                            ))}
                        </div>
                    </details>
                    <div className="employer-listing-actions">
                        <button type="submit" className="employer-main-button">{hasJob ? 'Save changes' : 'Save draft'}</button>
                        <button type="button" className="employer-other-button" onClick={() => setPreview(true)}>Preview</button>
                        <Link to="/employer/listings" className="employer-other-button">Back to My listings</Link>
                    </div>
                </fieldset>
            </form>
            {preview && (
                <ListingPreview
                    job={previewJob}
                    company={account.companyName}
                    onClose={closePreview}
                    actions={canSubmit && (
                        <button type="button" className="employer-main-button" disabled={busy} onClick={submitPreview}>Send for review</button>
                    )}
                />
            )}
            <dialog
                ref={warning}
                aria-labelledby="employer-review-warning-title"
                className="employer-listing-panel employer-listing-warning employer-listing-confirmation"
            >
                <h2 id="employer-review-warning-title">Send these changes for review?</h2>
                <p>Students won’t see the listing until ScoutSearch approves these changes.</p>
                <ul>{editedLabels.map((label) => <li key={label}>{label}</li>)}</ul>
                <div className="employer-listing-actions">
                    <form method="dialog"><button className="employer-other-button" autoFocus>Keep editing</button></form>
                    <button type="button" className="employer-main-button" onClick={() => { warning.current.close(); save(false); }}>
                        Send for review
                    </button>
                </div>
            </dialog>
        </div>
    );
}

function EditListing({ id, account, headingDescribedBy }) {
    const listing = useEmployerRead(loadEmployerJob, id);
    const job = listing.value;
    const readOnly = job?.status === 'closed'
        || (account.employerStatus === 'awaiting' && ['open', 'paused'].includes(job?.status));
    if (job && !readOnly) return <ListingEditor job={job} account={account} headingDescribedBy={headingDescribedBy} />;
    return (
        <div className="employer-listing-stack">
            <title>Edit listing | ScoutSearch</title>
            <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>Edit listing</h1>
            {listing.loading && <p role="status">Loading your listing…</p>}
            {listing.error && (
                <>
                    <p role="alert">{listing.error.message}</p>
                    <div><button type="button" className="employer-other-button" onClick={listing.retry}>Try again</button></div>
                </>
            )}
            {readOnly && <p>{job.status === 'closed' ? 'Reopen this listing or post it again before you edit it.' : 'This listing is read only while we check your organization.'}</p>}
            <div><Link className="employer-other-button" to="/employer/listings">Back to My listings</Link></div>
        </div>
    );
}

export default function PostOpportunity() {
    const { id } = useParams();
    const { account, headingDescribedBy } = useOutletContext();
    if (!canManageListings(account.employerStatus)) {
        return (
            <div className="employer-listing-stack">
                <title>Post an opportunity | ScoutSearch</title>
                <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>Post an opportunity</h1>
                <p>Your listings are read only until ScoutSearch verifies your organization.</p>
                <div><Link className="employer-other-button" to="/employer/listings">Go to My listings</Link></div>
            </div>
        );
    }
    if (id) return <EditListing id={id} account={account} headingDescribedBy={headingDescribedBy} />;
    return <ListingEditor account={account} headingDescribedBy={headingDescribedBy} />;
}

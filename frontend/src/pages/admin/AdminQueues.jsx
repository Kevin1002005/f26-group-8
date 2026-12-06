// The listing and report queues share a filter, loading state, and action feedback.
import { useEffect, useId, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { jobStatusWords, listReviewJobs, listReviewReports, mostNoteLetters, resolveReviewReport, reviewJob } from '../../data/admin.js';
import { listingFormBody, listingFormFields, listingFormSections, valuesFromListing } from '../../data/listing-form.js';
import { reportReasons } from '../../data/reports.js';
import { loggedInId } from '../../login-status.js';
import { OpportunityDialog, toOpportunity } from '../Discovery.jsx';

const listings = {
    title: 'Listings',
    noun: 'listing',
    load: listReviewJobs,
    filters: ['pending', 'open', 'paused', 'closed', 'rejected', 'reported'].map((value) =>
        [value, jobStatusWords[value] ?? 'With open reports']),
};
const reports = {
    title: 'Reports',
    noun: 'report',
    load: listReviewReports,
    filters: [['open', 'Open'], ['resolved', 'Resolved'], ['all', 'All']],
};
const labels = new Map(listingFormFields.map((field) => [field.name, field.label]));
const reasonWords = new Map(reportReasons);
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
const payChoices = [{ value: 'true', label: 'Yes' }, { value: 'false', label: 'No' }];
const shownStatuses = ['pending', 'open', 'paused', 'closed'];

function dateText(value) {
    const time = Date.parse(value);
    return Number.isFinite(time) ? dateFormat.format(time) : '—';
}

// Listings can include an old link that predates validation. Keep its text
// visible for review, but only offer navigation to a secure web address.
function secureLink(value) {
    try {
        const url = new URL(value);
        return url.protocol === 'https:' && !url.username && !url.password ? url.href : '';
    } catch {
        return '';
    }
}

function EditField({ field, value, error, change }) {
    const id = useId();
    if (field.kind === 'checks') {
        return (
            <fieldset aria-describedby={error ? id + '-error' : undefined}>
                <legend>{field.label}</legend>
                <div className="admin-edit-choices">
                    {field.choices.map((choice) => (
                        <label key={choice.value}>
                            <input type="checkbox" checked={value.includes(choice.value)} onChange={(event) => change(
                                event.target.checked ? [...value, choice.value] : value.filter((item) => item !== choice.value),
                            )} />
                            {choice.label}
                        </label>
                    ))}
                </div>
                {error && <p id={id + '-error'} className="admin-note-error">{error}</p>}
            </fieldset>
        );
    }

    const inputProps = {
        id,
        value,
        onChange: (event) => change(event.target.value),
        'aria-invalid': error ? true : undefined,
        'aria-describedby': error ? id + '-error' : undefined,
    };
    const choices = field.kind === 'boolean' ? payChoices : field.choices;
    return (
        <div>
            <label htmlFor={id} className="admin-note-label">{field.label}{field.kind === 'list' ? ' (one per line)' : ''}</label>
            {choices ? (
                <select {...inputProps} className="admin-filter-select">
                    <option value="">Not set</option>
                    {choices.map((choice) => <option value={choice.value} key={choice.value}>{choice.label}</option>)}
                </select>
            ) : field.kind === 'textarea' || field.kind === 'list' ? (
                <textarea {...inputProps} className="admin-note-box" rows={3} maxLength={field.maxLength} />
            ) : (
                <input {...inputProps} className="admin-filter-select" type={field.kind}
                    inputMode={field.inputMode} maxLength={field.maxLength} min={field.min} max={field.max} step={field.step} />
            )}
            {error && <p id={id + '-error'} className="admin-note-error">{error}</p>}
        </div>
    );
}

function ListingEdit({ job, error, busy, onSave, onCancel }) {
    const baseline = valuesFromListing(job);
    const [values, setValues] = useState(() => valuesFromListing(job));
    const changes = listingFormBody(values, baseline);

    return (
        <form className="admin-panel" onSubmit={(event) => { event.preventDefault(); onSave(changes); }}>
            <h4 className="admin-panel-title">Edit {job.title}</h4>
            <p className="admin-panel-text">The listing keeps its current status when you save.</p>
            {listingFormSections.map((section) => (
                <fieldset key={section.id} className="admin-edit-fields">
                    <legend>{section.title}</legend>
                    {section.fields.map((field) => (
                        <EditField key={field.name} field={field} value={values[field.name]}
                            error={error?.body?.field === field.name ? error.message : ''}
                            change={(value) => setValues((before) => ({ ...before, [field.name]: value }))} />
                    ))}
                </fieldset>
            ))}
            <div className="admin-panel-actions">
                <button type="submit" className="admin-button" disabled={busy || !Object.keys(changes).length}>Save changes</button>
                <button type="button" className="admin-button-other" disabled={busy} onClick={onCancel}>Cancel</button>
            </div>
        </form>
    );
}

function Confirmation({ action, busy, onConfirm, onCancel }) {
    const inputId = useId();
    const [note, setNote] = useState('');
    return (
        <form className="admin-panel" onSubmit={(event) => { event.preventDefault(); onConfirm(note.trim()); }}>
            <h4 className="admin-panel-title">{action.title}</h4>
            <p className="admin-panel-text">{action.detail}</p>
            {action.note && (
                <>
                    <label className="admin-note-label" htmlFor={inputId}>Reason the employer sees (required)</label>
                    <textarea id={inputId} className="admin-note-box" rows={3} maxLength={mostNoteLetters} required
                        value={note} onChange={(event) => setNote(event.target.value)} />
                </>
            )}
            <div className="admin-panel-actions">
                <button type="submit" className="admin-button admin-button-danger" disabled={busy || (action.note && !note.trim())}>{action.label}</button>
                <button type="button" className="admin-button-other" disabled={busy} onClick={onCancel}>Cancel</button>
            </div>
        </form>
    );
}

const jobActions = {
    reject: { title: 'Send this listing back?', detail: 'Students will stop seeing it. Its Apply link comes off saved tracker cards.', label: 'Send back', note: true, done: 'Listing sent back to the employer.' },
    delete: { title: 'Delete this listing?', detail: 'This permanently deletes the listing and clears its Apply link from saved tracker cards.', label: 'Delete listing', done: 'Listing deleted.' },
    approve: { done: 'Listing approved and live.' },
    edit: { done: 'Listing updated.' },
};
const reportActions = {
    'no-problem': { done: 'Report dismissed.' },
    removed: { title: 'Take down this listing?', detail: 'Students will stop seeing it. Its Apply link comes off saved tracker cards.', label: 'Take down listing', note: true, done: 'Listing taken down and report resolved.' },
    suspend: { title: 'Suspend this company?', detail: 'Its listings will be taken down and the employer account becomes read-only.', label: 'Suspend company', note: true, done: 'Company suspended and report resolved.' },
};

// A request captures the account before waiting for the server. On a stale
// review the admin gets a reload button and must read the refreshed listing.
function useReviewAction(onDone) {
    const [panel, setPanel] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const reviewButton = useRef(null);

    function choose(name, button) {
        reviewButton.current = button;
        setError(null);
        setPanel(name);
    }

    function cancel() {
        setError(null);
        setPanel('');
        reviewButton.current?.focus();
    }

    async function save(call, message) {
        if (busy) return;
        setBusy(true);
        setError(null);
        try {
            await call(loggedInId());
            setPanel('');
            onDone(message);
        } catch (failure) {
            setError(failure);
        } finally {
            setBusy(false);
        }
    }

    return { panel, busy, error, choose, cancel, save };
}

function ActionError({ error, onReload }) {
    if (!error) return null;
    return (
        <div className="admin-card-error">
            <p role="alert">{error.message}</p>
            {(error.status === 404 || error.status === 409) && error.body?.reason !== 'unverified' && (
                <button className="admin-button-other" type="button" onClick={onReload}>Reload queue</button>
            )}
        </div>
    );
}

function ListingCard({ job, onDone, onReload }) {
    const dialog = useRef(null);
    const action = useReviewAction(onDone);
    const href = secureLink(job.apply_url);
    const verified = job.employer?.employer_status === 'verified';
    const flags = job.flags ?? [];
    const changed = job.changed_fields ?? [];
    function run(name, value) {
        return action.save((account) => reviewJob(job, name, value, account), jobActions[name].done);
    }

    return (
        <article className="admin-company">
            <div className="admin-company-top">
                <h3 className="admin-company-name">{job.title}</h3>
                <span className="admin-status admin-status-unknown">{jobStatusWords[job.status] ?? job.status}</span>
            </div>
            <p className="admin-company-dates">
                {job.employer?.company_name ?? job.organization} · {verified ? 'Verified company' : 'Company awaiting verification'}
                {' · '}Submitted {dateText(job.submitted_at)}
            </p>
            {job.description && <p className="admin-review-long-text">{job.description}</p>}
            <p className="admin-review-long-text">
                <strong>Apply link </strong>
                {href ? <a className="admin-link" href={href} target="_blank" rel="noopener noreferrer">{job.apply_url}<span className="sr-only"> (opens in a new tab)</span></a> : job.apply_url || '—'}
            </p>
            {changed.length > 0 && <p><strong>Changed since approval </strong>{changed.map((field) => labels.get(field) ?? field).join(', ')}</p>}
            {job.review_note && <p className="admin-review-long-text"><strong>Review note </strong>{job.review_note}</p>}
            {job.open_reports > 0 && <p><Link to="/admin?tab=reports" className="admin-link">{job.open_reports} open {job.open_reports === 1 ? 'report' : 'reports'}</Link></p>}
            {flags.length > 0 && (
                <div className="admin-flags">
                    <h4 className="admin-flags-title">Check before approving</h4>
                    <ul className="admin-flags-list">{flags.map((flag) => <li key={flag} className="admin-flag">{flag}</li>)}</ul>
                </div>
            )}
            <div className="admin-actions">
                <button type="button" className="admin-button-other" onClick={() => dialog.current?.showModal()}
                    aria-label={'Preview ' + job.title}>Preview</button>
                {job.status === 'pending' && verified && (
                    <button type="button" className="admin-button" disabled={action.busy || Boolean(action.panel)}
                        aria-label={'Approve ' + job.title} onClick={() => run('approve')}>Approve</button>
                )}
                {shownStatuses.includes(job.status) && (
                    <button type="button" className="admin-button-other" disabled={action.busy}
                        aria-label={'Send back ' + job.title} onClick={(event) => action.choose('reject', event.currentTarget)}>Send back</button>
                )}
                <button type="button" className="admin-button-other" disabled={action.busy}
                    aria-label={'Edit ' + job.title} onClick={(event) => action.choose('edit', event.currentTarget)}>Edit</button>
                <button type="button" className="admin-button-other" disabled={action.busy}
                    aria-label={'Delete ' + job.title} onClick={(event) => action.choose('delete', event.currentTarget)}>Delete</button>
            </div>
            {action.panel === 'edit' && (
                <ListingEdit job={job} error={action.error} busy={action.busy} onCancel={action.cancel}
                    onSave={(fields) => run('edit', fields)} />
            )}
            {action.panel && action.panel !== 'edit' && (
                <Confirmation key={action.panel} action={jobActions[action.panel]} busy={action.busy}
                    onCancel={action.cancel} onConfirm={(value) => run(action.panel, value)} />
            )}
            <ActionError error={action.error} onReload={onReload} />
            <OpportunityDialog opportunity={toOpportunity(job)} ref={dialog} isGuest readOnly preview idPrefix="admin-preview-" />
        </article>
    );
}

function ReportCard({ report, count, onDone, onReload }) {
    const action = useReviewAction(onDone);
    function run(name, note) {
        return action.save((account) => resolveReviewReport(report.id, name, note, account), reportActions[name].done);
    }

    return (
        <article className="admin-company">
            <div className="admin-company-top">
                <h3 className="admin-company-name">{report.title}</h3>
                <span className="admin-status admin-status-unknown">{report.resolved_at ? 'Resolved' : 'Open report'}</span>
            </div>
            <p className="admin-company-dates">{report.company_name} · Reported {dateText(report.created_at)}</p>
            <p>{reasonWords.get(report.reason) ?? report.reason}</p>
            {report.details && <p className="admin-review-long-text">{report.details}</p>}
            {report.job_id && count > 0 && <p>{count} open {count === 1 ? 'report' : 'reports'} in this queue for this listing</p>}
            {report.employer_id && !report.resolved_at && (
                <p><Link className="admin-link" to="/admin?tab=listings&status=reported">Review reported listings</Link></p>
            )}
            {report.resolved_at ? (
                <p>{report.resolution === 'removed' ? 'Listing removed' : 'Dismissed'} · {dateText(report.resolved_at)}</p>
            ) : (
                <div className="admin-actions">
                    <button type="button" className="admin-button-other" disabled={action.busy || Boolean(action.panel)}
                        aria-label={'Dismiss report about ' + report.title} onClick={() => run('no-problem')}>Dismiss</button>
                    {report.employer_id && (
                        <>
                            {shownStatuses.includes(report.job_status) && (
                                <button type="button" className="admin-button-other" disabled={action.busy}
                                    aria-label={'Take down ' + report.title} onClick={(event) => action.choose('removed', event.currentTarget)}>Take down</button>
                            )}
                            <button type="button" className="admin-button-other" disabled={action.busy}
                                aria-label={'Suspend company ' + report.company_name} onClick={(event) => action.choose('suspend', event.currentTarget)}>Suspend company</button>
                        </>
                    )}
                </div>
            )}
            {action.panel && (
                <Confirmation key={action.panel} action={reportActions[action.panel]} busy={action.busy}
                    onCancel={action.cancel} onConfirm={(note) => run(action.panel, note)} />
            )}
            <ActionError error={action.error} onReload={onReload} />
        </article>
    );
}

export default function AdminQueues({ section, requestedStatus }) {
    const isListings = section === 'listings';
    const queue = isListings ? listings : reports;
    const filter = queue.filters.some(([value]) => value === requestedStatus) ? requestedStatus : queue.filters[0][0];
    const [, setParams] = useSearchParams();
    const [result, setResult] = useState(null);
    const [reload, setReload] = useState(0);
    const [feedback, setFeedback] = useState(null);
    const message = useRef(null);

    useEffect(() => {
        let active = true;
        queue.load(filter).then(
            (items) => { if (active) setResult({ filter, reload, items }); },
            (error) => { if (active) setResult({ filter, reload, error }); },
        );
        return () => { active = false; };
    }, [filter, queue, reload]);

    useEffect(() => {
        if (feedback && feedback.filter === filter) message.current?.focus();
    }, [feedback, filter]);

    const shown = result?.filter === filter && result.reload === reload ? result : null;
    const items = shown?.items ?? [];
    const counts = new Map();
    if (!isListings) {
        for (const item of items) {
            if (item.job_id && !item.resolved_at) counts.set(item.job_id, (counts.get(item.job_id) ?? 0) + 1);
        }
    }
    function refresh() {
        setReload((number) => number + 1);
    }

    function done(words) {
        setFeedback({ words, filter });
        refresh();
    }

    return (
        <section className="admin-section" aria-labelledby="admin-queue-title">
            <h2 className="admin-section-title" id="admin-queue-title">{queue.title}</h2>
            <div className="admin-filter">
                <label htmlFor="admin-queue-filter" className="admin-filter-label">Show</label>
                <select id="admin-queue-filter" className="admin-filter-select" value={filter} onChange={(event) => {
                    setFeedback(null);
                    setParams({ tab: section, status: event.target.value });
                }}>
                    {queue.filters.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
            </div>
            <p ref={message} role="status" tabIndex={-1} className={'admin-message' + (feedback ? ' admin-message-shown' : '')}>
                {feedback?.filter === filter ? feedback.words : ''}
            </p>
            {shown?.error ? (
                <div className="admin-load-error">
                    <p role="alert">{shown.error.message}</p>
                    <button type="button" className="admin-button-other" onClick={refresh}>Try again</button>
                </div>
            ) : (
                <p role="status" className="admin-list-status">
                    {shown ? `${items.length} ${queue.noun}${items.length === 1 ? '' : 's'}.` : `Loading ${queue.title.toLowerCase()}…`}
                </p>
            )}
            {items.length > 0 && (
                <ul className="admin-company-list">
                    {items.map((item) => (
                        <li key={item.id}>
                            {isListings
                                ? <ListingCard job={item} onDone={done} onReload={refresh} />
                                : <ReportCard report={item} count={counts.get(item.job_id) ?? 0} onDone={done} onReload={refresh} />}
                        </li>
                    ))}
                </ul>
            )}
        </section>
    );
}

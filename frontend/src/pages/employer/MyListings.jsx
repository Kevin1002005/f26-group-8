// My listings shows what the employer posted and only offers actions that
// apply to the current listing and account state.
import { useCallback, useState } from 'react';
import { Link, useLocation, useNavigate, useOutletContext, useSearchParams } from 'react-router';
import {
    canManageListings, changeEmployerJob, listingDate, listingDateToday, listingStatuses, loadEmployerJobs, useEmployerRead,
} from '../../data/employer-jobs.js';
import ListingPreview from './ListingPreview.jsx';

const actionsForStatus = {
    draft: [],
    pending: [],
    open: ['pause', 'close', 'copy'],
    paused: ['resume', 'close', 'copy'],
    closed: ['reopen', 'copy'],
    rejected: ['copy'],
};
const actionLabels = {
    pause: 'Pause', resume: 'Resume', close: 'Close', reopen: 'Reopen', copy: 'Post again', delete: 'Delete',
};

function canEdit(status, employerStatus) {
    if (employerStatus === 'verified') return status !== 'closed';
    return employerStatus === 'awaiting' && ['draft', 'pending', 'rejected'].includes(status);
}

function listingActions(job, employerStatus) {
    if (!canManageListings(employerStatus)) return [];
    const actions = employerStatus === 'verified' ? actionsForStatus[job.status] ?? [] : [];
    const withCopy = actions.includes('copy') || employerStatus === 'verified' ? actions : ['copy'];
    return !job.approved_at && ['draft', 'pending', 'rejected'].includes(job.status) ? [...withCopy, 'delete'] : withCopy;
}

function personalStatus(job, today) {
    if (job.status === 'open' && job.deadline && job.deadline < today) return 'Expired';
    return listingStatuses[job.status] || 'Status unavailable';
}

function Listing({ job, employerStatus, today, busy, onPreview, onAction }) {
    const edit = canEdit(job.status, employerStatus);
    const editTitle = ['draft', 'rejected'].includes(job.status) ? 'Edit and submit' : 'Edit';
    const actions = listingActions(job, employerStatus);
    return (
        <li>
            <article className="employer-listing-panel">
                <div className="employer-listing-row-top">
                    <h2>{job.title}</h2>
                    <span className="employer-listing-status" data-status={job.status}>{personalStatus(job, today)}</span>
                </div>
                {job.deadline && <p>Deadline <time dateTime={job.deadline}>{listingDate(job.deadline)}</time></p>}
                {job.status === 'pending' && job.submitted_at && (
                    <p>Sent for review <time dateTime={job.submitted_at}>{listingDate(job.submitted_at)}</time></p>
                )}
                {job.review_note && <p><strong>ScoutSearch’s note</strong> {job.review_note}</p>}
                {job.changed_fields?.length > 0 && job.status === 'pending' && (
                    <p>Changed since last approval: {job.changed_fields.join(', ')}.</p>
                )}
                <div className="employer-listing-actions">
                    <button type="button" className="employer-other-button" aria-label={'Preview ' + job.title} onClick={() => onPreview(job)}>
                        Preview
                    </button>
                    {edit && (
                        <Link className="employer-other-button" to={job.id + '/edit'} aria-label={editTitle + ' ' + job.title}>
                            {editTitle}
                        </Link>
                    )}
                    {['open', 'paused', 'closed'].includes(job.status) && (
                        <Link className="employer-other-button" to={'/discovery?job=' + encodeURIComponent(job.id)} aria-label={'View ' + job.title + ' on Opportunities'}>
                            View on Opportunities
                        </Link>
                    )}
                    {actions.map((action) => (
                        <button
                            key={action}
                            type="button"
                            className="employer-other-button"
                            aria-label={actionLabels[action] + ' ' + job.title}
                            disabled={busy}
                            onClick={() => onAction(job, action)}
                        >
                            {actionLabels[action]}
                        </button>
                    ))}
                </div>
            </article>
        </li>
    );
}

const finished = {
    pause: 'Listing paused.', resume: 'Listing resumed.', close: 'Listing closed.', reopen: 'Listing reopened.', delete: 'Listing deleted.',
};

export default function MyListings() {
    const { account, headingDescribedBy } = useOutletContext();
    const listings = useEmployerRead(loadEmployerJobs);
    const [params, setParams] = useSearchParams();
    const location = useLocation();
    const navigate = useNavigate();
    const [preview, setPreview] = useState(null);
    const [today] = useState(listingDateToday);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState(() => location.state?.listingMessage ?? '');
    const [problem, setProblem] = useState('');
    const closePreview = useCallback(() => setPreview(null), []);
    const status = listings.value?.employer_status ?? account.employerStatus;
    const jobs = listings.value?.jobs ?? [];
    const selection = params.get('status');
    const filter = Object.hasOwn(listingStatuses, selection) ? selection : '';
    const shown = filter ? jobs.filter((job) => job.status === filter) : jobs;

    async function change(job, action) {
        if (busy) return;
        if (action === 'delete' && !window.confirm('Delete “' + job.title + '”? This can’t be undone.')) return;

        setBusy(true);
        setMessage(actionLabels[action] + ' requested…');
        setProblem('');
        try {
            const result = await changeEmployerJob(listings.account, job.id, action);
            if (action === 'copy' && result?.job?.id) {
                navigate('/employer/listings/' + encodeURIComponent(result.job.id) + '/edit', {
                    state: { listingMessage: 'Draft copied. Add a deadline if you need one.' },
                });
                return;
            }
            setMessage(result.sent_for_review || (['resume', 'reopen'].includes(action) && result?.job?.status === 'pending')
                ? 'Sent for review. Students will see the listing after approval.'
                : finished[action] || 'Your draft copy is ready in My listings.');
            listings.retry();
        } catch (error) {
            setMessage('');
            setProblem(error.message);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="employer-listing-stack">
            <title>My listings | ScoutSearch</title>
            <header>
                <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>My listings</h1>
                <p className="employer-page-intro">See where your listings stand and manage what students can see.</p>
            </header>
            <p role="status" className={message ? undefined : 'sr-only'}>{message}</p>
            {problem && <p className="employer-field-error" role="alert">{problem}</p>}
            {listings.loading && <p role="status">Loading your listings…</p>}
            {listings.error && (
                <section className="employer-listing-panel">
                    <p role="alert">{listings.error.message}</p>
                    <button type="button" className="employer-other-button" onClick={listings.retry}>Try again</button>
                </section>
            )}
            {listings.value && (
                <>
                    <div className="employer-listing-actions">
                        <label className="employer-listing-filter">
                            Listing status
                            <select value={filter} onChange={(event) => setParams(event.target.value ? { status: event.target.value } : {})}>
                                <option value="">All statuses</option>
                                {Object.entries(listingStatuses).map(([key, label]) => <option value={key} key={key}>{label}</option>)}
                            </select>
                        </label>
                        {canManageListings(status) && (
                            <Link to="/employer/post" className="employer-main-button">Post an opportunity</Link>
                        )}
                    </div>
                    {status === 'awaiting' && (
                        <p role="status">{jobs.filter((job) => job.status === 'pending').length} of 3 waiting for review while your organization is being checked.</p>
                    )}
                    {shown.length ? (
                        <ul className="employer-listing-stack">
                            {shown.map((job) => (
                                <Listing key={job.id} job={job} employerStatus={status} today={today} busy={busy} onPreview={setPreview} onAction={change} />
                            ))}
                        </ul>
                    ) : (
                        <p>{filter ? 'No listings match this status.' : 'Your listings will appear here when you save or submit an opportunity.'}</p>
                    )}
                </>
            )}
            {preview && <ListingPreview job={preview} company={account.companyName} onClose={closePreview} />}
        </div>
    );
}

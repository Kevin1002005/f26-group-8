// The employer dashboard uses the employer's own listing data for next steps
// and deadlines. It does not show any student activity other than the masked
// weekly press counts supplied by the server.
import { useState } from 'react';
import { Link, useOutletContext } from 'react-router';
import { ApplyPressCounts } from './Applicants.jsx';
import { canManageListings, listingDate, listingDateToday, listingStatuses, loadEmployerJobs, useEmployerRead } from '../../data/employer-jobs.js';

export default function Overview() {
    const { account, headingDescribedBy } = useOutletContext();
    const listings = useEmployerRead(loadEmployerJobs);
    const jobs = listings.value?.jobs ?? [];
    const status = listings.value?.employer_status ?? account.employerStatus;
    const canManage = canManageListings(status);
    const [today] = useState(listingDateToday);
    const cutoff = new Date(today);
    cutoff.setUTCDate(cutoff.getUTCDate() + 14);
    const inTwoWeeks = cutoff.toISOString().slice(0, 10);
    const deadlines = jobs.filter((job) => job.status === 'open' && job.deadline && job.deadline >= today && job.deadline <= inTwoWeeks)
        .sort((first, second) => first.deadline.localeCompare(second.deadline));
    const needsChanges = jobs.filter((job) => job.status === 'rejected').length;

    return (
        <div className="employer-listing-stack">
            <title>Employer overview | ScoutSearch</title>
            <header>
                <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>Overview</h1>
                <p className="employer-page-intro">Manage opportunities for {account.companyName || 'your organization'}.</p>
            </header>

            {listings.loading && <p role="status">Loading your listings…</p>}
            {listings.error && (
                <section className="employer-listing-panel">
                    <p role="alert">{listings.error.message}</p>
                    <button type="button" className="employer-other-button" onClick={listings.retry}>Try again</button>
                </section>
            )}
            {listings.value && (
                <>
                    <section className="employer-listing-panel">
                        <h2>Your listings</h2>
                        <dl className="employer-listing-counts">
                            {Object.entries(listingStatuses).map(([key, label]) => (
                                <div key={key}><dt>{label}</dt><dd>{jobs.filter((job) => job.status === key).length}</dd></div>
                            ))}
                        </dl>
                        <div className="employer-listing-actions">
                            {canManage && (
                                <Link className="employer-main-button" to="/employer/post">
                                    {jobs.length ? 'Post an opportunity' : 'Post your first opportunity'}
                                </Link>
                            )}
                            <Link className="employer-other-button" to="/employer/listings">Go to My listings</Link>
                        </div>
                    </section>
                    <section className="employer-listing-panel">
                        <h2>Deadlines in the next 14 days</h2>
                        {deadlines.length ? (
                            <table className="employer-listing-table">
                                <thead><tr><th scope="col">Live listing</th><th scope="col">Deadline</th></tr></thead>
                                <tbody>
                                    {deadlines.map((job) => (
                                        <tr key={job.id}>
                                            <th scope="row">{job.title}</th>
                                            <td><time dateTime={job.deadline}>{listingDate(job.deadline)}</time></td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        ) : <p>No live listings are due in the next 14 days.</p>}
                    </section>
                    {canManage && needsChanges > 0 && (
                        <section className="employer-listing-panel">
                            <h2>Review your team notes</h2>
                            <p>{needsChanges} {needsChanges === 1 ? 'listing needs' : 'listings need'} changes before we can review again.</p>
                            <Link className="employer-other-button" to="/employer/listings?status=rejected">See listings that need changes</Link>
                        </section>
                    )}
                </>
            )}
            <ApplyPressCounts compact />
        </div>
    );
}

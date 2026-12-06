// Students apply on the employer's site. This page shows weekly button presses
// using only the privacy-protected totals the server provides.
import { Link, useOutletContext } from 'react-router';
import { listingDate, loadApplyCounts, useEmployerRead } from '../../data/employer-jobs.js';

export function ApplyPressCounts({ compact = false }) {
    const counts = useEmployerRead(loadApplyCounts);
    const jobs = counts.value?.job_counts ?? [];
    const visibleJobs = compact ? jobs.slice(0, 3) : jobs;
    return (
        <section className="employer-listing-panel">
            <h2>Apply button presses</h2>
            {counts.loading && <p role="status">Loading weekly counts…</p>}
            {counts.error && (
                <>
                    <p role="alert">{counts.error.message}</p>
                    <button type="button" className="employer-other-button" onClick={counts.retry}>Try again</button>
                </>
            )}
            {counts.value && (
                <>
                    <p>
                        Week of {listingDate(counts.value.week_of) || 'this week'} (Boston time).
                        {' '}A press opens your application link. It may or may not lead to an application.
                    </p>
                    {visibleJobs.length > 0 ? (
                        <table className="employer-listing-table">
                            <caption className="sr-only">Apply button presses by listing</caption>
                            <thead><tr><th scope="col">Listing</th><th scope="col">Presses</th></tr></thead>
                            <tbody>
                                {visibleJobs.map((job) => (
                                    <tr key={job.job_id}><th scope="row">{job.title}</th><td>{job.count}</td></tr>
                                ))}
                            </tbody>
                        </table>
                    ) : <p>There are no listings with counts to show yet.</p>}
                    {compact && <Link to="/employer/applicants" className="employer-other-button">Go to Applicants</Link>}
                </>
            )}
        </section>
    );
}

export default function Applicants() {
    const { headingDescribedBy } = useOutletContext();
    return (
        <div className="employer-listing-stack">
            <title>Applicants | ScoutSearch</title>
            <header>
                <h1 className="employer-page-title" aria-describedby={headingDescribedBy}>Applicants</h1>
                <p className="employer-page-intro">
                    Students apply through the link on your listing. ScoutSearch never collects applications or shares
                    student information with employers. Check your application form or hiring system for submissions.
                </p>
            </header>
            <ApplyPressCounts />
        </div>
    );
}

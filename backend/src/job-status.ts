// job-status.ts says which job statuses students can reach, in one place, so every route agrees.
//
// The jobs table's status says where a listing is (backend/sql/jobs.sql, and the employer
// portal's statuses):
//   open      live: listed on Opportunities, and anyone can apply
//   paused    its employer stopped it for now (it still says what an admin approved)
//   closed    over: no longer listed
//   pending   waiting for an admin to check it            } students never see these:
//   draft     only its employer has seen it                } not in the lists, not by link,
//   rejected  an admin asked for changes, or took it down   } and not on a tracker
//
// The lists (GET /api/jobs, /for-me, /picked) only ever show 'open' jobs.
// LINKABLE is what a saved link (GET /api/jobs/:id) and "Save to My applications" may still
// reach: a student who saved a job before it was paused or closed shouldn't get "not found".
// It's a list of what's ALLOWED, not of what's hidden, so a status added later stays hidden
// until someone decides otherwise. (Before, these routes hid only 'pending', so a new status
// like 'draft' would have been public by link: QA and the database engineer caught that.)
// (Object.freeze: no code can add a status to this list while the server runs. Change it here,
// on purpose, and add a test for the new status)
export const LINKABLE_STATUSES: readonly string[] = Object.freeze(['open', 'paused', 'closed']);

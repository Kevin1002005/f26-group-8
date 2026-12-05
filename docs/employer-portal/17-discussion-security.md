# Discussion round: Security Engineer on plan v1 + migration 08

1. BLOCKING in A1-A17:
- A3 + A12: invert the review-trigger list: EVERY field goes to review except the deadline (at most 1 year ahead) and pause/close. A12 adds free text A3 doesn't list (benefits, schedule, department, coop_term, required_documents): an approved listing could change benefits to "text me on WhatsApp" and go live unreviewed.
- A6 + architect's re-request rule: lets a suspended employer unsuspend themselves (.eq('employer_verified', false) matches suspended; 08 step 1 turns that write into 'awaiting'). Fix: re-request only from a student or employer_status 'rejected'; the trigger must never change 'suspended' because of an employer_verified write.
- A7: the typed business email is checked by nothing; admin domain checks use the CONFIRMED login email; admin screen labels the typed email "not checked".
- A10: "fewer than 5" applied on the SERVER; JSON never contains a raw count under 5.

2. Conflicts:
- C1: accept simple A3 (edited listing hides until re-approved), safer than a shadow copy. Conditions: clear the job cache after every successful PATCH; change the listing's version on every edit; owners can't delete a listing once approved (architect's rule).
- C2: side with FDE: no company-domain email required; flag free domains + domain mismatches; Kevin checks those by hand (website, business listing, public phone). Reviewing every listing makes this proportionate.
- C5: neither paused nor "close every live listing" (closed shows by link; A4 allows instant reopen). Suspension moves every listing to 'rejected' with note "account suspended" (404 by link); for a scam also clear tracker links. Lifting reopens nothing; each listing resubmitted. No new status needed.
- C6: MFA can wait (M2) if: Kevin's admin account separate from his student/testing account; Google with 2-step verification or a long unique password; Supabase dashboard 2FA now (the SQL Editor is the real master key).
- C7: keeping Anthony's tested routes under /api/jobs is fine if each action has exactly one write path; approve/reject/suspend/take-down only in admin.ts behind requireRole('admin') at the router level; if employer.ts gets write routes, the duplicate JB5 routes are deleted in the same change.
- C9: "Not accepting applications right now" fine (paused always holds approved text since edits move it to pending). GET /:id leaves out apply_url for any listing that isn't open.

3. Migration 08 must change:
- Step 7 set_employer_status: 'verified' must not open pending jobs (A1); 'rejected'/'suspended' move open, paused, pending listings to 'rejected' with a note (not to 'pending', which would flood the review queue).
- roles.sql verify_employer still opens every pending job and 08's trigger keeps old calls working: replace it in the same file so it doesn't open jobs, or drop it.
- Listing version: trigger on jobs increments an integer version on every update; "approve what you saw" can't be skipped by any code path; no timestamp-precision compare.
- job_stats: Apply presses by week only, drop views; atomic insert ... on conflict do update; route checks uuid, per-IP limit in memory only, never logs the user id.
- Security definer/revokes good. Manual check: /rest/v1/rpc/set_employer_status with the publishable key -> "permission denied".

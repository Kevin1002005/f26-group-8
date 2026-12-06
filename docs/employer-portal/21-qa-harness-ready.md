# QA: harness ready (2026-12-05)

Folder: C:\Users\sunfl\AppData\Local\Temp\claude\6a37f6c4b9b99cbc\b1aaa92e-9090-4c4a-a5e9-0b6a57cb845c\scratchpad\scoutsearch-tests\ (backup stack.mjs.before-employer). Repo untouched.

stack.mjs:
- HEAD = GET without a body (same SQL/filters/RLS).
- Prefer count=exact -> Content-Range first-last/total (*/total when no rows; always */total for HEAD); partial counted page -> 206. supabase-js { count, head: true } works.
- Role helpers (email/id may be undefined for defaults):
  createStudent(email, id, { level = 'college', onboarded = true, data, profile }) (student_profiles row when onboarded or a level is given; onboarded_at null then);
  createEmployer(email, id, { company = 'Test Company', verified = false, profile }) (company: null = no company; no student_profiles row);
  createAdmin(email, id, { profile }). profile = extra profiles columns. Each returns { id, email, token, role, ... }.
- Publishable key + a valid user token runs as authenticated with auth.uid() (was 401).
- Errors use PostgREST's full status table.
- Unknown table names re-read the table list (tables made during a test work).
- Extra SQL: startStack({ sqlFiles: [...DEFAULT_SQL_FILES, 'employer-portal.sql'] }); a path with a slash loads a draft from outside the repo. startStack throws if any backend/sql/*.sql is neither loaded nor in SKIPPED_SQL_FILES (drop-old-users.sql), or a listed file is missing/duplicated. WHEN employer-portal.sql LANDS IN THE REPO: add it to DEFAULT_SQL_FILES in stack.mjs, or every suite stops at startup.
- rpc: POST /rest/v1/rpc/<fn> calls public.<fn> with the JSON body as named args, as the request's role (grants/RLS apply). void -> 204; value -> 200 JSON; rows -> array; raise exception -> 400 { code, message, details, hint } with the SQLSTATE (P0001 or e.g. 23514); 42501 -> 401 guest / 403 logged in; unknown function/args -> 404 PGRST202; GET rpc -> 405.

Results: employer-smoke-check.mjs (new) 26/0; sql-check 59/0; account-check 16/0; persist-api-check 154/0; opportunities-api-check 45/0; slots-api-check 38/0.

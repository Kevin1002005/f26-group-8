// A FAKE Supabase, only for tests (routes.test.ts, employer.test.ts, job-cache.test.ts). The real
// app never imports this file.
//
// Why: the route tests need a database, but the real Supabase project is shared by the whole
// team (and the live site), so tests must never write to it. This is a tiny web server on
// this computer that answers the same kind of requests supabase-js sends, with the tables
// kept in memory. Point SUPABASE_URL at it before db.ts is loaded, and the routes talk to it
// without knowing the difference.
//
// It only knows the little bit of Supabase our routes use:
//   /auth/v1/user               "is this login token real?" (what authenticateToken's getClaims asks)
//   /auth/v1/admin/users/<id>   DELETE: deletes an account (Delete my account, account.ts)
//   /rest/v1/<table>            select / insert / upsert / update / delete, with the filters eq, neq,
//                               in, is, lt, lte, gt, gte, like, ilike, not.<any of them>, and "or" /
//                               "and" groups (nested too), order, limit, offset, a row count, .single()
//   /rest/v1/rpc/<function>     a database function: a test says what it does with registerRpc
// and a few of the database's own rules (defaults, unique ids, foreign keys and what happens to the
// rows that point at a deleted one, the checks in backend/sql/, and the employer portal's triggers
// in employer-portal.sql: profiles_keep_employer_status and its refusals, the company profile's
// version, counting listing edits, the open rules, how a new listing starts, and clearing tracker
// links when a listing is deleted), with the same error codes Postgres gives (23505, 23503, 23514...).
// It's a stand-in, not the real thing: the QA harness runs the real SQL (scratchpad stack.mjs).
// When a route needs something new from the database, add it here AND check it there.
import http from 'node:http';
import { randomUUID } from 'node:crypto';

type Row = Record<string, unknown>;

// the "database": one list of rows per table. (Tables a test uses that aren't listed here, like
// applications, are made the first time they're used, with no rules)
export const tables: Record<string, Row[]> = {
  profiles: [], jobs: [], employer_profiles: [], job_reports: [], admin_actions: [], job_apply_presses: [],
};

// the ids that exist in auth.users (Supabase's own list of accounts). profiles.id must be one of
// these (the foreign key in profiles.sql). Delete an id here to fake a deleted account
export const authUsers = new Set<string>();

// login token -> who it belongs to. A token that isn't in here is refused, like an expired one
const tokens = new Map<string, { id: string; email: string | null }>();

// tables that answer every request with a 500, to test what a route does when the database fails.
// 'auth.admin' makes deleting an account fail the same way
export const brokenTables = new Set<string>();

// columns to pretend don't exist yet, as 'table.column' (e.g. 'jobs.department'): to test new code
// against a database where a .sql file hasn't been run yet (the real one answers 42703 then)
export const missingColumns = new Set<string>();

// profile ids where "another tab" adds the profile right after our route looked for it.
// This fakes two first visits at the same moment (plans.md S4d)
export const profileRaces = new Set<string>();

// how many times each table was read (GET), to check how often a route asks the database
export const reads: Record<string, number> = {};

// a function to run once, right after the next read of a table has been worked out (and just
// before it's sent): to fake something changing while a route is still busy with what it
// read (job-cache.test.ts)
export const afterNextRead: Record<string, () => void> = {};

// the same, but right after the next update (PATCH) of a table, whether or not it changed a row:
// to fake something changing between a route's update and its next question
export const afterNextWrite: Record<string, () => void> = {};

// while a table has a promise here, answers to reads of it wait until the promise resolves:
// to keep a load "still running" for as long as a test needs (job-cache.test.ts)
export const holdReads: Record<string, Promise<void>> = {};

// how many reads of each table are being answered right now, and the most there ever were at
// once: to check that the server never runs two big loads at the same time
export const inFlight: Record<string, number> = {};
export const mostInFlight: Record<string, number> = {};

// ---------- database functions (supabase.rpc) ----------
// The real ones are in backend/sql (set_employer_status, review_job, count_apply_press...). The fake
// doesn't run SQL, so a test says what each one does:
//   registerRpc('set_employer_status', (args) => { ...change tables...; return 2; })
// args is what the route sent ({ target_id, new_status, ... }). Return the function's answer
// (undefined for a function that "returns void"), or throw rpcError('23514', 'message') to fake the
// function stopping with an error (the route gets { error: { code, message } }).
// Every call is written down in rpcCalls, so a test can check what a route asked for.
// resetFake forgets the handlers, so register them inside each test (or in a beforeEach after it)
export type RpcHandler = (args: Row) => unknown;
const rpcHandlers = new Map<string, RpcHandler>();
export const rpcCalls: { name: string; args: Row }[] = [];
export function registerRpc(name: string, handler: RpcHandler) {
  rpcHandlers.set(name, handler);
}
// an error a handler can throw: what Postgres sends back when a function stops with "raise exception"
// (P0001), or refuses something (e.g. 23514 from a check). status is the HTTP status PostgREST uses
export function rpcError(code: string, message: string, status = 400) {
  return Object.assign(new Error(message), { fakeDbError: { status, code, message } as DbError });
}

// empties everything between tests
export function resetFake() {
  for (const name of Object.keys(tables)) tables[name] = [];
  for (const list of [reads, afterNextRead, afterNextWrite, holdReads, inFlight, mostInFlight]) {
    for (const name of Object.keys(list)) delete list[name];
  }
  authUsers.clear();
  tokens.clear();
  brokenTables.clear();
  missingColumns.clear();
  profileRaces.clear();
  rpcHandlers.clear();
  rpcCalls.length = 0;
  nextActionId = 1;
}

// a made-up login token that looks like a real Supabase one (header.payload.signature).
// "HS256" makes getClaims ask /auth/v1/user whether the token is real (instead of checking a
// signature itself), and that's the question this fake answers.
// (So this fakes a project that signs tokens the older, HS256 way. A project with the newer
// signing keys checks the signature itself and never asks /auth/v1/user, so there a token can
// still pass for a few minutes after its account is deleted. The "deleted account" test fakes
// that case: the token passes, but the account is gone from auth.users.)
// register: false makes a token the fake has never heard of (like one from another project)
function base64url(value: object) {
  return Buffer.from(JSON.stringify(value)).toString('base64url');
}
export function tokenFor(id: string, email: string | null, options: { register?: boolean } = {}) {
  const header = base64url({ alg: 'HS256', typ: 'JWT' });
  const payload = base64url({
    sub: id, email, role: 'authenticated', is_anonymous: false,
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
  const token = `${header}.${payload}.ZmFrZQ`;
  if (options.register !== false) tokens.set(token, { id, email });
  return token;
}

// a new logged-in person: in auth.users, with a token. Their profile row is NOT made here
// (GET /api/auth/me makes it, like on the real site). Use addProfile for that
export function newUser(email: string | null = 'someone@example.com') {
  const id = randomUUID();
  authUsers.add(id);
  return { id, email, token: tokenFor(id, email) };
}

// puts a profile row straight into the fake table, with the same defaults as profiles.sql + roles.sql
// + employer-portal.sql. Like the real trigger, employer_status follows the role and employer_verified:
// addProfile(id, { role: 'employer', employer_verified: true }) is a verified employer, and
// { role: 'employer', employer_status: 'suspended' } a suspended one
export function addProfile(id: string, fields: Row = {}) {
  const row = keepEmployerStatus(null, { ...profileDefaults(), id, email: null, ...fields });
  tables.profiles!.push(row);
  return row;
}

// puts a row straight into any table, with that table's defaults (and, for profiles, the trigger
// above), but none of the checks: for setting up a test quickly. Gives back the row
export function addRow(table: string, fields: Row = {}) {
  let row = { ...(DEFAULTS[table]?.() ?? {}), ...fields };
  if (table === 'profiles') row = keepEmployerStatus(null, row);
  (tables[table] ?? (tables[table] = [])).push(row);
  return row;
}

const now = () => new Date().toISOString();

function profileDefaults(): Row {
  return {
    username: null, display_name: null, avatar_url: null, created_at: now(),
    role: 'student', company_name: null, employer_verified: false,
    // employer-portal.sql step 1
    employer_status: null, employer_note: null, employer_requested_at: null, employer_reviewed_at: null,
  };
}

function jobDefaults(): Row {
  return {
    id: randomUUID(), location: null, setting: null, paid: null, pay_text: null, deadline: null,
    description: null, requirements: [], apply_url: null, posted_by: null, created_at: now(),
    posted_at: now(), external_id: null, status: 'pending', last_seen_at: null,
    // employer-portal.sql step 3: the listing fields
    department: null, responsibilities: [], skills: [], employment_type: null, start_date: null, end_date: null,
    pay_min: null, pay_max: null, pay_period: null, benefits: [], coop_term: null, duration_weeks: null,
    eligible_majors: [], eligible_years: [], min_age: null, min_experience_years: null, schedule: null,
    apply_instructions: null, required_documents: [],
    // step 4: review (edited_at defaults to now(), like the real column)
    version: 1, approved_version: null, submitted_at: null, edited_at: now(), approved_at: null,
    reviewed_at: null, reviewed_by: null, review_note: null, approved_copy: null,
  };
}

// admin_actions.id is "generated always as identity": 1, 2, 3...
let nextActionId = 1;

// each table's defaults (the "default ..." in its create table), for a new row
const DEFAULTS: Record<string, () => Row> = {
  profiles: profileDefaults,
  jobs: jobDefaults,
  employer_profiles: () => ({
    website: null, industry: null, description: null, company_size: null, headquarters: null,
    contact_name: null, business_email: null, contact_phone: null, attested_at: null, created_at: now(), updated_at: now(),
    // step 2b: one more every time the company profile changes (countCompanyEdits below)
    version: 1,
  }),
  job_reports: () => ({ id: randomUUID(), details: null, created_at: now(), resolved_at: null, resolved_by: null, resolution: null }),
  admin_actions: () => ({
    id: nextActionId++, admin_id: null, employer_id: null, employer_email: null, job_id: null, report_id: null, job_version: null,
    label: null, note: null, created_at: now(),
  }),
  job_apply_presses: () => ({ presses: 0 }),
};

// the columns each fake table has (the same as the real ones in backend/sql/). A route that asks
// for any other column gets the same 400 error (42703) the real database gives, so a typo, or a
// column from a .sql file nobody ran, fails the tests instead of only failing on the live site
const COLUMNS: Record<string, string[]> = {
  profiles: ['id', 'email', ...Object.keys(profileDefaults())],
  // (ai_*: jobs.sql step 8)
  jobs: ['title', 'organization', 'type', 'level', 'source', 'ai_majors', 'ai_skills', 'ai_tagged_at', ...Object.keys(jobDefaults())],
  employer_profiles: ['employer_id', ...Object.keys(DEFAULTS.employer_profiles!())],
  job_reports: ['job_id', 'job_title', 'organization', 'reporter_id', 'reason', ...Object.keys(DEFAULTS.job_reports!())],
  admin_actions: ['action', 'id', 'admin_id', 'employer_id', 'employer_email', 'job_id', 'report_id', 'job_version', 'label', 'note', 'created_at'],
  job_apply_presses: ['job_id', 'week', 'presses'],
};
function unknownColumn(table: string, columns: string[]): string | null {
  const gone = columns.find((column) => missingColumns.has(`${table}.${column}`));
  if (gone) return gone;
  const known = COLUMNS[table];
  if (!known) return null;
  return columns.find((column) => !known.includes(column)) ?? null;
}

// the unique rules of each table. The first one is the primary key (what an upsert matches on
// when the route doesn't say). Postgres never counts two nulls as the same, so a row with a null
// in one of the columns never clashes
const UNIQUE: Record<string, string[][]> = {
  profiles: [['id']],
  jobs: [['id'], ['source', 'external_id']],
  employer_profiles: [['employer_id']],
  job_reports: [['id'], ['job_id', 'reporter_id']],
  admin_actions: [['id']],
  job_apply_presses: [['job_id', 'week']],
};
const sameKey = (a: Row, b: Row, columns: string[]) =>
  columns.every((column) => a[column] !== null && a[column] !== undefined && String(a[column]) === String(b[column]));

// the foreign keys: [table, column, the table it points at, what happens when that row is deleted].
// They all point at an id column. (profiles.id -> auth.users is handled on its own: see deleteAccount)
const REFERENCES: [string, string, string, 'cascade' | 'set null'][] = [
  ['employer_profiles', 'employer_id', 'profiles', 'cascade'],
  ['jobs', 'posted_by', 'profiles', 'cascade'],
  ['jobs', 'reviewed_by', 'profiles', 'set null'],
  ['job_reports', 'reporter_id', 'profiles', 'cascade'],
  ['job_reports', 'resolved_by', 'profiles', 'set null'],
  ['job_reports', 'job_id', 'jobs', 'set null'],
  ['admin_actions', 'admin_id', 'profiles', 'set null'],
  ['admin_actions', 'employer_id', 'profiles', 'set null'],
  ['admin_actions', 'job_id', 'jobs', 'set null'],
  ['admin_actions', 'report_id', 'job_reports', 'set null'],
  ['job_apply_presses', 'job_id', 'jobs', 'cascade'],
  ['applications', 'job_id', 'jobs', 'set null'],
];

// a Postgres-style error: what PostgREST sends back when the database refuses something
type DbError = { status: number; code: string; message: string };
const dbError = (status: number, code: string, message: string): DbError => ({ status, code, message });
const refused = (rule: string) => dbError(400, '23514', rule);

// the longest text some columns may hold (char_length: letters, not bytes), from the checks in backend/sql
const MOST_LETTERS: Record<string, Record<string, number>> = {
  profiles: { employer_note: 500 },
  jobs: { department: 100, coop_term: 50, schedule: 200, apply_instructions: 2000, review_note: 500 },
  employer_profiles: { website: 200, industry: 100, description: 2000, headquarters: 200, contact_name: 100, business_email: 254 },
  job_reports: { job_title: 300, organization: 300, details: 1000 },
  admin_actions: { label: 300, note: 500 },
};
// a value is in the list (or empty)
const oneOf = (value: unknown, list: string[]) => value === null || value === undefined || list.includes(value as string);
// every item of a list is in the allowed list ("<@" in SQL)
const allIn = (value: unknown, list: string[]) => !Array.isArray(value) || value.every((item) => list.includes(item));
const between = (value: unknown, low: number, high: number) => value === null || value === undefined || (Number(value) >= low && Number(value) <= high);

// the rules the real tables have (profiles.sql, roles.sql, jobs.sql, employer-portal.sql).
// Gives back an error, or null
const NOT_FOR_OUR_STUDENTS = /\b(ph\.?\s?d|doctoral|postdoctoral|post-?docs?|master['’]?s|mba|graduate|grad)\b/i;
export const JOB_STATUSES = ['draft', 'pending', 'open', 'paused', 'closed', 'rejected'];
export const EMPLOYER_STATUSES = ['awaiting', 'verified', 'rejected', 'suspended'];
// the statuses students can reach (job-status.ts's LINKABLE): an employer listing in one of these
// always holds the version an admin approved
const SHOWN = ['open', 'paused', 'closed'];
function checkRow(table: string, row: Row): DbError | null {
  // Postgres can't store the "null" character \u0000, or half of an emoji (a lone surrogate),
  // in a text column: 22P05 (in text[] lists too)
  const texts = Object.values(row).flatMap((value) => Array.isArray(value) ? value : [value]);
  if (texts.some((value) => typeof value === 'string' && (value.includes('\u0000') || !value.isWellFormed()))) {
    return dbError(400, '22P05', 'unsupported Unicode escape sequence');
  }
  for (const [column, most] of Object.entries(MOST_LETTERS[table] ?? {})) {
    const value = row[column];
    if (typeof value === 'string' && Array.from(value).length > most) return refused(`${table}_${column}_check`);
  }
  // a foreign key: the row it points at has to exist (23503)
  for (const [child, column, parent] of REFERENCES) {
    const value = row[column];
    if (child !== table || value === null || value === undefined) continue;
    if (!(tables[parent] ?? []).some((other) => other.id === value)) return dbError(409, '23503', `${table}_${column}_fkey`);
  }

  if (table === 'profiles') {
    if (!['student', 'employer', 'admin'].includes(row.role as string)) return refused('profiles_role_check');
    if (!oneOf(row.employer_status, EMPLOYER_STATUSES)) return refused('profiles_employer_status_check');
  }
  if (table === 'jobs') {
    if (typeof row.title !== 'string' || typeof row.organization !== 'string') return dbError(400, '23502', 'null value in a not-null column');
    if (!oneOf(row.type, ['internship', 'co-op', 'research', 'program'])) return refused('jobs_type_check');
    if (!oneOf(row.level, ['high-school', 'college', 'both'])) return refused('jobs_level_check');
    if ((row.type == null || row.level == null) && !(row.source === 'employer' && row.status === 'draft')) {
      return refused('jobs_type_level_unless_draft');
    }
    if (row.setting !== null && !['remote', 'hybrid', 'on-site'].includes(row.setting as string)) return refused('jobs_setting_check');
    if (!JOB_STATUSES.includes(row.status as string)) return refused('jobs_status_check');
    // imported jobs keep the old three statuses
    if (row.source !== 'employer' && !['pending', 'open', 'closed'].includes(row.status as string)) return refused('jobs_new_statuses_employer_only');
    // an employer listing students can reach (open, or paused or closed by link) is exactly the
    // version an admin approved (jobs_shown_means_approved, step 5)
    if (row.source === 'employer' && SHOWN.includes(row.status as string) && row.version !== row.approved_version) {
      return refused('jobs_shown_means_approved');
    }
    if (row.reviewed_by !== null && row.reviewed_by !== undefined && row.reviewed_by === row.posted_by) return refused('jobs_no_self_review');
    if (row.apply_url !== null && !/^https?:\/\//i.test(row.apply_url as string)) return refused('jobs_apply_url_is_web_link');
    if (NOT_FOR_OUR_STUDENTS.test(row.title)) return refused('jobs_title_for_our_students');
    const employerOk = row.source === 'employer' && row.posted_by !== null && row.external_id === null;
    const outsideOk = row.source !== 'employer' && row.posted_by === null && row.external_id !== null && row.apply_url !== null;
    if (!employerOk && !outsideOk) return refused('jobs_check');
    // the listing fields (employer-portal.sql step 3) and their rules (step 5)
    if (!oneOf(row.employment_type, ['full-time', 'part-time', 'contract'])) return refused('jobs_employment_type_check');
    if (!oneOf(row.pay_period, ['hour', 'week', 'month', 'year', 'total'])) return refused('jobs_pay_period_check');
    if (!between(row.duration_weeks, 1, 104)) return refused('jobs_duration_weeks_check');
    if (!between(row.min_age, 13, 21)) return refused('jobs_min_age_check');
    if (!between(row.min_experience_years, 0, 15)) return refused('jobs_min_experience_years_check');
    if (!between(row.pay_min, 0, Infinity) || !between(row.pay_max, -Infinity, 1000000)) return refused('jobs_pay_check');
    if (!allIn(row.eligible_years, ['grade-9', 'grade-10', 'grade-11', 'grade-12', 'first-year', 'second-year', 'third-year', 'fourth-year', 'fifth-year'])) {
      return refused('jobs_eligible_years_check');
    }
    if (!allIn(row.required_documents, ['resume', 'cover-letter', 'transcript', 'portfolio', 'references', 'writing-sample'])) {
      return refused('jobs_required_documents_check');
    }
    for (const [column, most] of [['responsibilities', 20], ['skills', 30], ['benefits', 20], ['eligible_majors', 40]] as const) {
      if (Array.isArray(row[column]) && (row[column] as unknown[]).length > most) return refused(`jobs_${column}_check`);
    }
    if (row.start_date && row.end_date && String(row.end_date) < String(row.start_date)) return refused('jobs_dates_in_order');
    const noPay = (row.pay_min === null || row.pay_min === undefined) && (row.pay_max === null || row.pay_max === undefined);
    if ((row.pay_min != null && row.pay_max != null && Number(row.pay_max) < Number(row.pay_min))
      || noPay !== (row.pay_period === null || row.pay_period === undefined)) return refused('jobs_pay_range');
  }
  if (table === 'employer_profiles') {
    if (typeof row.employer_id !== 'string') return dbError(400, '23502', 'null value in a not-null column');
    if (row.website != null && !/^https:\/\//i.test(row.website as string)) return refused('employer_profiles_website_check');
    if (!oneOf(row.company_size, ['1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001+'])) return refused('employer_profiles_company_size_check');
    if (row.business_email != null && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.business_email as string)) return refused('employer_profiles_business_email_check');
    if (row.contact_phone != null && !/^[0-9+(). -]{7,30}$/.test(row.contact_phone as string)) return refused('employer_profiles_contact_phone_check');
  }
  if (table === 'job_reports') {
    if (typeof row.job_title !== 'string' || typeof row.organization !== 'string' || typeof row.reporter_id !== 'string') {
      return dbError(400, '23502', 'null value in a not-null column');
    }
    if (!['scam', 'asks-for-money', 'asks-for-personal-info', 'not-for-students', 'wrong-details', 'offensive', 'other'].includes(row.reason as string)) {
      return refused('job_reports_reason_check');
    }
    if (!oneOf(row.resolution, ['removed', 'no-problem'])) return refused('job_reports_resolution_check');
    if ((row.resolved_at == null) !== (row.resolution == null)) return refused('job_reports_check');
  }
  if (table === 'admin_actions') {
    const actions = ['employer-awaiting', 'employer-verified', 'employer-rejected', 'employer-suspended',
      'job-approved', 'job-rejected', 'job-edited', 'job-closed', 'job-deleted', 'report-resolved'];
    if (!actions.includes(row.action as string)) return refused('admin_actions_action_check');
  }
  if (table === 'job_apply_presses') {
    if (typeof row.job_id !== 'string' || typeof row.week !== 'string') return dbError(400, '23502', 'null value in a not-null column');
    if (!(Number(row.presses) >= 0)) return refused('job_apply_presses_presses_check');
  }
  return null;
}

// ---------- the triggers in employer-portal.sql ----------

// profiles_keep_employer_status (step 1): employer_status and employer_verified stay in step.
// old = the row before (null for a new row: then a row made with only employer_verified follows it)
function keepEmployerStatus(old: Row | null, row: Row): Row {
  const next = { ...row };
  if (!old && (next.employer_status === null || next.employer_status === undefined) && next.employer_verified === true) {
    next.employer_status = 'verified';
  }
  next.employer_status = next.role === 'employer' ? (next.employer_status ?? 'awaiting') : null;
  next.employer_verified = next.employer_status === 'verified';
  return next;
}

// The same trigger's refusals, for a CHANGE to a profile (the security review of P1). In the real
// database only set_employer_status may change an employer's state (it turns on a setting the
// trigger checks). Nothing here is set_employer_status: the tests fake that function with
// registerRpc, and those handlers change the rows directly. So every change that comes through
// the fake's REST API is a route's own write, and gets the same answer the real database gives one:
//   - employer_verified written on its own: refused
//   - employer_status changed, except null -> 'awaiting' (a student asking) and 'rejected' ->
//     'awaiting' (asking again): refused
//   - role changed away from employer while suspended, or with any listing that isn't a draft: refused
// row = the old row with the changes, before keepEmployerStatus tidies it. Gives back an error, or null
function profileChangeProblem(old: Row, row: Row): DbError | null {
  const toUse = 'Change an employer\'s state with public.set_employer_status(...)';
  if (row.employer_verified !== old.employer_verified && same(row.employer_status, old.employer_status)) return refused(toUse);
  if (row.role === 'employer' && !same(row.employer_status, old.employer_status)
    && !(row.employer_status === 'awaiting' && (old.employer_status == null || old.employer_status === 'rejected'))) {
    return refused(toUse);
  }
  if (old.role === 'employer' && row.role !== 'employer') {
    if (old.employer_status === 'suspended') return refused('A suspended employer account can\'t stop being an employer');
    const shown = (tables.jobs ?? []).some((j) => j.posted_by === old.id && j.source === 'employer' && j.status !== 'draft');
    if (shown) return refused('This employer still has listings students could have seen');
  }
  return null;
}

// employer_profiles_count_edits (step 2b): the company profile's version goes up by exactly one
// whenever a company box changes, or a change asks for a new version (the company name trigger
// below); otherwise it stays (nobody can set it by hand)
const COMPANY_BOXES = ['website', 'industry', 'description', 'company_size', 'headquarters', 'contact_name', 'business_email', 'contact_phone'];
function countCompanyEdits(old: Row, row: Row): Row {
  const changed = COMPANY_BOXES.some((column) => !same(old[column], row[column])) || !same(old.version, row.version);
  return { ...row, version: changed ? Number(old.version) + 1 : old.version };
}

// profiles_count_company_name (step 2b): after a profile's company_name changes, its company
// profile (if it has one) gets a new version too. Runs after the profile change is saved
function afterProfileSaved(old: Row, row: Row) {
  if (same(old.company_name, row.company_name)) return;
  const company = (tables.employer_profiles ?? []).find((c) => c.employer_id === row.id);
  if (company) company.version = Number(company.version) + 1;
}

// the listing fields whose change raises version (step 7): everything but the deadline and status
const VERSIONED = ['title', 'organization', 'type', 'level', 'location', 'setting', 'paid', 'pay_text', 'description',
  'requirements', 'apply_url', 'department', 'responsibilities', 'skills', 'employment_type', 'start_date', 'end_date',
  'pay_min', 'pay_max', 'pay_period', 'benefits', 'coop_term', 'duration_weeks', 'eligible_majors', 'eligible_years',
  'min_age', 'min_experience_years', 'schedule', 'apply_instructions', 'required_documents'];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// jobs_count_employer_edits (step 7), for an employer listing being changed
function countEmployerEdits(old: Row, row: Row): Row {
  const next = { ...row };
  if (VERSIONED.some((column) => !same(old[column], next[column]))) {
    next.version = Number(old.version) + 1;
    next.edited_at = now();
  } else {
    next.version = old.version;   // nobody sets it by hand
  }
  // an admin's own edit (reviewed_at and reviewed_by stamped) of a listing students can already
  // reach counts as approved, and restarts the 90 days. Only when the status stays the same:
  // every move INTO open goes through review_job
  if (old.status === next.status && SHOWN.includes(next.status as string)
    && next.reviewed_by != null && next.reviewed_at !== old.reviewed_at) {
    next.approved_version = next.version;
    next.approved_at = now();
    next.approved_copy = Object.fromEntries(VERSIONED.map((field) => [field, next[field] ?? null]));
  }
  return next;
}

// jobs_employer_open_rules (step 8), for an employer listing that is open after an insert or a
// change (whatever columns the change names). Gives back the row, or an error
const NINETY_DAYS = 90 * 24 * 60 * 60 * 1000;
function employerOpenRules(old: Row | null, row: Row): Row | DbError {
  if (row.source !== 'employer' || row.status !== 'open') return row;
  if (old && old.status === 'open') return row;
  const owner = tables.profiles!.find((p) => p.id === row.posted_by);
  if (!owner || owner.role !== 'employer' || owner.employer_status !== 'verified') {
    return refused('Only a verified employer\'s listing can be open');
  }
  if (!row.approved_at || Date.parse(String(row.approved_at)) < Date.now() - NINETY_DAYS) {
    return refused('This listing needs a new review before it can open');
  }
  const next = { ...row };
  if (!old || old.approved_at == null) next.posted_at = now();
  return next;
}

// jobs_new_employer_listing (step 8b): a NEW employer listing starts as a draft or waiting for
// review, with version 1 and the review columns empty, whatever was sent. Gives back the row, or an error
function newEmployerListing(row: Row): Row | DbError {
  if (row.source !== 'employer') return row;
  if (row.status !== 'draft' && row.status !== 'pending') return refused('A new employer listing starts as a draft or waiting for review');
  return {
    ...row, version: 1, approved_version: null, approved_at: null, reviewed_at: null, reviewed_by: null, review_note: null,
    submitted_at: row.status === 'pending' ? now() : null,
  };
}

// a new row: the table's defaults, the triggers (in the real database's order: by name), then the checks
function newRow(table: string, fields: Row): Row | DbError {
  if (table === 'admin_actions' && 'id' in fields) return dbError(400, '428C9', 'cannot insert a non-DEFAULT value into column "id"');
  let row: Row = { ...(DEFAULTS[table]?.() ?? {}), ...fields };
  if (table === 'profiles') row = keepEmployerStatus(null, row);
  if (table === 'jobs') {
    const opened = employerOpenRules(null, row);
    if (isError(opened)) return opened;
    const started = newEmployerListing(opened);
    if (isError(started)) return started;
    row = started;
  }
  return checkRow(table, row) ?? row;
}

// a changed row: the old row with the changes, the triggers, then the checks
function changedRow(table: string, old: Row, changes: Row): Row | DbError {
  let row: Row = { ...old, ...changes };
  if (table === 'profiles') {
    const problem = profileChangeProblem(old, row);
    if (problem) return problem;
    row = keepEmployerStatus(old, row);
  }
  if (table === 'employer_profiles') row = countCompanyEdits(old, row);
  if (table === 'jobs' && row.source === 'employer') {
    row = countEmployerEdits(old, row);
    const opened = employerOpenRules(old, row);
    if (isError(opened)) return opened;
    row = opened;
  }
  return checkRow(table, row) ?? row;
}

// what happens after rows are saved: the AFTER triggers (profiles_count_company_name)
function afterSaved(table: string, changed: { old: Row; row: Row }[]) {
  if (table === 'profiles') for (const { old, row } of changed) afterProfileSaved(old, row);
  if (table !== 'jobs') return;
  for (const { old, row } of changed) {
    if (row.source !== 'employer' || old.status !== row.status || row.reviewed_by == null || old.reviewed_at === row.reviewed_at) continue;
    const owner = tables.profiles!.find((profile) => profile.id === row.posted_by);
    addRow('admin_actions', {
      admin_id: row.reviewed_by, action: 'job-edited', employer_id: row.posted_by,
      employer_email: owner?.email ?? null, job_id: row.id, job_version: row.version, label: row.title,
    });
  }
}
const isError = (value: Row | DbError): value is DbError =>
  typeof value.status === 'number' && typeof value.code === 'string' && typeof value.message === 'string' && Object.keys(value).length === 3;

// a unique rule this row would break (among the table's other rows), or null
function clash(table: string, row: Row, others: Row[]): DbError | null {
  for (const columns of UNIQUE[table] ?? []) {
    if (others.some((other) => other !== row && sameKey(other, row, columns))) return dbError(409, '23505', `${table}_${columns.join('_')}_key`);
  }
  return null;
}

// takes rows out of a table, then does what each foreign key says to the rows that point at them:
// deletes them too ("on delete cascade") or empties the column ("on delete set null")
export function removeRows(table: string, doomed: Row[]) {
  if (doomed.length === 0) return;
  // jobs_clear_tracker_links (step 8c): an employer listing's link comes off students' trackers
  // BEFORE it's deleted (matched by job_id, which "on delete set null" empties just below)
  if (table === 'jobs' && tables.applications) {
    const employerIds = new Set(doomed.filter((row) => row.source === 'employer').map((row) => row.id));
    for (const card of tables.applications) if (employerIds.has(card.job_id) && card.link != null) card.link = null;
  }
  tables[table] = (tables[table] ?? []).filter((row) => !doomed.includes(row));
  const ids = new Set(doomed.map((row) => row.id));
  for (const [child, column, parent, onDelete] of REFERENCES) {
    if (parent !== table || !tables[child]) continue;
    const pointing = tables[child]!.filter((row) => ids.has(row[column]));
    if (onDelete === 'cascade') removeRows(child, pointing);
    else for (const row of pointing) row[column] = null;
  }
}

// deleting an account in Supabase Auth: everything tied to auth.users goes with it
// (profiles, the tracker, resumes, the student profile: "on delete cascade" in backend/sql)
function deleteAccount(id: string) {
  authUsers.delete(id);
  removeRows('profiles', tables.profiles!.filter((row) => row.id === id));
  for (const table of ['applications', 'resumes', 'student_profiles']) {
    if (tables[table]) removeRows(table, tables[table]!.filter((row) => row.student_id === id));
  }
}

// ---------- filters ----------

// splits "a,b(c,d),"e,f"" at the commas that aren't inside brackets or "quotes"
function splitTop(text: string): string[] {
  const parts: string[] = [];
  let depth = 0, quoted = false, start = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"' && text[i - 1] !== '\\') quoted = !quoted;
    else if (!quoted && char === '(') depth++;
    else if (!quoted && char === ')') depth--;
    else if (!quoted && depth === 0 && char === ',') {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts.filter((part) => part !== '');
}
// "a value" or a value -> a value
const unquote = (value: string) => value.length >= 2 && value.startsWith('"') && value.endsWith('"')
  ? value.slice(1, -1).replace(/\\(.)/g, '$1') : value;

// is this text a date and time ("2026-12-05T10:00:00.000Z"), compared as a moment, not as text?
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T/;
// compares a cell with a filter's value like Postgres would: numbers as numbers, times as moments,
// everything else as text. null if the cell is empty (then no comparison is true)
function compare(cell: unknown, value: string): number | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'number') return cell - Number(value);
  const text = String(cell);
  if (DATE_TIME.test(text) && !Number.isNaN(Date.parse(value))) return Date.parse(text) - Date.parse(value);
  return text < value ? -1 : text > value ? 1 : 0;
}

// does a row pass one filter from the address, like  status=eq.open  or  id=in.(a,b)?
//   or=(a.is.null,b.gte.2026-11-30)   passes if any part does; and=(...) if every part does.
//   The parts can be groups themselves: or=(a.eq.1,and(b.eq.2,c.is.null))
//   not. in front of an operator turns it around: status=not.in.(draft,rejected)
function passes(row: Row, column: string, expression: string): boolean {
  if (column === 'or' || column === 'and') return group(row, column, expression);
  if (column === 'not.or' || column === 'not.and') return !group(row, column.slice(4), expression);
  if (expression.startsWith('not.')) return !passes(row, column, expression.slice(4));
  const dot = expression.indexOf('.');
  const op = expression.slice(0, dot);
  const value = unquote(expression.slice(dot + 1));
  const cell = row[column];
  const text = cell === null || cell === undefined ? null : String(cell);
  switch (op) {
    case 'eq': return compare(cell, value) === 0;
    // like Postgres: a null cell is never "not equal" to anything (null <> 'x' isn't true)
    case 'neq': { const c = compare(cell, value); return c !== null && c !== 0; }
    case 'in': return splitTop(value.replace(/^\(|\)$/g, '')).map(unquote).some((item) => compare(cell, item) === 0);
    case 'is':
      if (value === 'null') return cell === null || cell === undefined;
      return text === value;   // is.true / is.false
    case 'lt': { const c = compare(cell, value); return c !== null && c < 0; }
    case 'lte': { const c = compare(cell, value); return c !== null && c <= 0; }
    case 'gt': { const c = compare(cell, value); return c !== null && c > 0; }
    case 'gte': { const c = compare(cell, value); return c !== null && c >= 0; }
    // like / ilike: * or % is "anything"; ilike ignores upper/lower case
    case 'like':
    case 'ilike': {
      if (text === null) return false;
      const pattern = value.split(/[*%]/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp(`^${pattern}$`, op === 'ilike' ? 'is' : 's').test(text);
    }
    default: throw new Error(`fake-supabase doesn't know the filter "${op}" (add it)`);
  }
}

// an "or" or "and" group: "(a.is.null,and(b.eq.1,c.gt.2))"
function group(row: Row, kind: string, expression: string): boolean {
  const results = groupParts(expression).map((part) => 'kind' in part
    ? (part.negate ? !group(row, part.kind, part.inner) : group(row, part.kind, part.inner))
    : passes(row, part.column, part.expression));
  return kind === 'or' ? results.some(Boolean) : results.every(Boolean);
}

// the parts of a group: "(a.is.null,and(b.eq.1))" ->
//   [{ column: 'a', expression: 'is.null' }, { kind: 'and', negate: false, inner: '(b.eq.1)' }]
type GroupPart = { column: string; expression: string } | { kind: string; negate: boolean; inner: string };
function groupParts(expression: string): GroupPart[] {
  return splitTop(expression.replace(/^\(|\)$/g, '')).map((part) => {
    const nested = part.match(/^(not\.)?(and|or)(\(.*\))$/s);
    if (nested) return { kind: nested[2]!, negate: Boolean(nested[1]), inner: nested[3]! };
    const dot = part.indexOf('.');
    return { column: part.slice(0, dot), expression: part.slice(dot + 1) };
  });
}

// every column a filter names (for the "does this column exist?" check)
function filterColumns(column: string, expression: string): string[] {
  if (!['or', 'and', 'not.or', 'not.and'].includes(column)) return [column];
  return groupParts(expression).flatMap((part) => 'kind' in part ? filterColumns(part.kind, part.inner) : [part.column]);
}

// only the asked-for columns, like  select=id,title
function pick(row: Row, select: string | null): Row {
  if (!select || select === '*') return { ...row };
  const out: Row = {};
  for (const column of select.split(',')) out[column] = row[column] ?? null;
  return out;
}

// sorts like  order=created_at.desc,id.asc  (numbers as numbers)
function sortRows(rows: Row[], order: string | null) {
  if (!order) return rows;
  const keys = order.split(',').map((part) => {
    const [column, direction] = part.split('.');
    return { column: column!, desc: direction === 'desc' };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc } of keys) {
      const x = a[column], y = b[column];
      const diff = typeof x === 'number' && typeof y === 'number' ? x - y : (String(x ?? '') < String(y ?? '') ? -1 : String(x ?? '') > String(y ?? '') ? 1 : 0);
      if (diff !== 0) return (diff < 0 ? -1 : 1) * (desc ? -1 : 1);
    }
    return 0;
  });
}

// the words in the address that aren't filters
const NOT_FILTERS = new Set(['select', 'order', 'limit', 'offset', 'columns', 'on_conflict']);

function send(res: http.ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'Content-Type': 'application/json', ...headers });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

function handleRest(req: http.IncomingMessage, res: http.ServerResponse, table: string, url: URL, body: unknown) {
  if (brokenTables.has(table)) return send(res, 500, { code: 'XX000', message: 'the fake database is broken on purpose' });
  const rows = tables[table] ?? (tables[table] = []);
  const params = url.searchParams;
  const filters = [...params.entries()].filter(([key]) => !NOT_FILTERS.has(key));
  const matches = (row: Row) => filters.every(([column, expression]) => passes(row, column, expression));
  const prefer = String(req.headers.prefer ?? '');
  const wantsRows = prefer.includes('return=representation');
  const single = String(req.headers.accept ?? '').includes('application/vnd.pgrst.object+json');
  const select = params.get('select');

  // every column the request names (to read, filter, sort, write, or upsert on) has to exist
  const named = [
    ...(select && select !== '*' ? select.split(',') : []),
    ...filters.flatMap(([column, expression]) => filterColumns(column, expression)),
    ...(params.get('order') ?? '').split(',').filter(Boolean).map((part) => part.split('.')[0]!),
    ...(params.get('on_conflict') ?? '').split(',').filter(Boolean),
    ...(body && typeof body === 'object' ? (Array.isArray(body) ? body : [body]).flatMap((row) => Object.keys(row as Row)) : []),
  ];
  const missing = unknownColumn(table, named);
  if (missing) return send(res, 400, { code: '42703', message: `column ${table}.${missing} does not exist` });

  // the answer, shaped the way supabase-js expects it
  const answer = (status: number, result: Row[]) => {
    const shaped = result.map((row) => pick(row, select));
    // .single() wants exactly one row; PostgREST says 406 otherwise
    if (single) {
      if (shaped.length !== 1) return send(res, 406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      return send(res, status, shaped[0]);
    }
    return send(res, status, shaped);
  };

  if (req.method === 'GET' || req.method === 'HEAD') {
    reads[table] = (reads[table] ?? 0) + 1;
    inFlight[table] = (inFlight[table] ?? 0) + 1;
    mostInFlight[table] = Math.max(mostInFlight[table] ?? 0, inFlight[table]!);
    // the answer is worked out right now (below), but only sent when the table isn't held
    // (holdReads). afterNextRead runs just before it's sent, so its change isn't in the answer,
    // and it always runs before the route gets the answer (not "probably", by timing)
    // (" | undefined": a table usually has no hook or hold, but TypeScript assumes a Record has every key)
    const hook = afterNextRead[table] as (() => void) | undefined;
    if (hook) delete afterNextRead[table];
    const hold = holdReads[table] as Promise<void> | undefined;
    const reply = (status: number, answerBody: unknown, headers: Record<string, string> = {}) => {
      const deliver = () => {
        // (?? 1: if resetFake ran while this answer was held, the count is gone; don't make it NaN)
        inFlight[table] = (inFlight[table] ?? 1) - 1;
        // (a hook that throws still lets the answer go out, so a test fails instead of hanging)
        try { hook?.(); } catch (err) { console.error('afterNextRead hook failed:', err); }
        if (req.method === 'HEAD') {
          res.writeHead(status, headers);
          return res.end();
        }
        send(res, status, answerBody, headers);
      };
      // (deliver twice: the answer goes out even if the hold's promise is rejected)
      if (hold) hold.then(deliver, deliver);
      else deliver();
    };
    let found = sortRows(rows.filter(matches), params.get('order'));
    const total = found.length;
    const offset = Number(params.get('offset') ?? 0);
    const limit = params.has('limit') ? Number(params.get('limit')) : Infinity;
    found = found.slice(offset, offset + limit);

    // a "race": another tab adds this profile right after we looked (see profileRaces)
    if (table === 'profiles') {
      for (const [column, expression] of filters) {
        const id = expression.slice(3);
        if (column === 'id' && expression.startsWith('eq.') && profileRaces.has(id)) {
          profileRaces.delete(id);
          addProfile(id);
        }
      }
    }

    const headers: Record<string, string> = {};
    if (/count=exact/.test(prefer)) headers['Content-Range'] = total === 0 ? '*/0' : `0-${total - 1}/${total}`;
    if (req.method === 'HEAD') return reply(200, undefined, headers);
    const shaped = found.map((row) => pick(row, select));
    if (single) {
      if (shaped.length !== 1) return reply(406, { code: 'PGRST116', message: 'JSON object requested, multiple (or no) rows returned' });
      return reply(200, shaped[0], headers);
    }
    return reply(200, shaped, headers);
  }

  if (req.method === 'POST') {
    const list = (Array.isArray(body) ? body : [body]) as Row[];
    // an upsert (supabase-js .upsert()): a row that clashes with one already there changes it
    // (merge-duplicates) or is skipped (ignore-duplicates), instead of failing with 23505.
    // It matches on on_conflict's columns, or the primary key
    const merge = prefer.includes('resolution=merge-duplicates');
    const ignore = prefer.includes('resolution=ignore-duplicates');
    const conflictOn = params.get('on_conflict')?.split(',') ?? UNIQUE[table]?.[0] ?? ['id'];
    const added: Row[] = [];
    const changed: { old: Row; row: Row }[] = [];
    for (const fields of list) {
      if (table === 'profiles' && !authUsers.has(fields.id as string)) return send(res, 409, dbError(409, '23503', 'profiles_id_fkey'));
      const existing = (merge || ignore) ? rows.find((other) => sameKey(other, fields, conflictOn)) : undefined;
      if (existing && ignore) continue;
      const row = existing ? changedRow(table, existing, fields) : newRow(table, fields);
      if (isError(row)) return send(res, row.status, row);
      const problem = clash(table, row, [...rows.filter((other) => other !== existing), ...added, ...changed.map((c) => c.row)]);
      if (problem) return send(res, problem.status, problem);
      if (existing) changed.push({ old: existing, row });
      else added.push(row);
    }
    // only save once every row passed the rules (like a real transaction)
    for (const { old, row } of changed) rows[rows.indexOf(old)] = row;
    rows.push(...added);
    afterSaved(table, changed);
    return wantsRows ? answer(201, [...changed.map((c) => c.row), ...added]) : send(res, 201, undefined);
  }

  if (req.method === 'PATCH') {
    const changed: { old: Row; row: Row }[] = [];
    for (const old of rows.filter(matches)) {
      const row = changedRow(table, old, body as Row);
      if (isError(row)) return send(res, row.status, row);
      changed.push({ old, row });
    }
    for (const { old, row } of changed) {
      const problem = clash(table, row, [...rows.filter((other) => other !== old), ...changed.filter((c) => c.old !== old).map((c) => c.row)]);
      if (problem) return send(res, problem.status, problem);
    }
    // only save once every row passed the rules (like a real transaction)
    for (const { old, row } of changed) rows[rows.indexOf(old)] = row;
    afterSaved(table, changed);
    // something else changes right after this update (afterNextWrite), before the route goes on
    const hook = afterNextWrite[table] as (() => void) | undefined;
    if (hook) {
      delete afterNextWrite[table];
      try { hook(); } catch (err) { console.error('afterNextWrite hook failed:', err); }
    }
    return wantsRows ? answer(200, changed.map((c) => c.row)) : send(res, 204, undefined);
  }

  if (req.method === 'DELETE') {
    const removed = rows.filter(matches);
    removeRows(table, removed);
    return wantsRows ? answer(200, removed) : send(res, 204, undefined);
  }

  return send(res, 405, { message: 'method not allowed' });
}

// POST /rest/v1/rpc/<name>: runs the handler a test registered (see registerRpc)
async function handleRpc(req: http.IncomingMessage, res: http.ServerResponse, name: string, body: unknown) {
  if (req.method !== 'POST') return send(res, 405, { code: 'PGRST117', message: 'only POST is faked for rpc' });
  const handler = rpcHandlers.get(name);
  if (!handler) {
    return send(res, 404, { code: 'PGRST202', message: `Could not find the function public.${name} (the test didn't registerRpc it)` });
  }
  const args = (body && typeof body === 'object' ? body : {}) as Row;
  rpcCalls.push({ name, args });
  try {
    const result = await handler(args);
    // a function that "returns void" answers with no body
    return result === undefined ? send(res, 204, undefined) : send(res, 200, result);
  } catch (err) {
    const fake = (err as { fakeDbError?: DbError }).fakeDbError;
    if (fake) return send(res, fake.status, { code: fake.code, message: fake.message, details: null, hint: null });
    console.error(`fake rpc ${name} crashed:`, err);
    return send(res, 500, { code: 'XX000', message: String(err) });
  }
}

// starts the fake on a free port. Gives back its address, for SUPABASE_URL
export async function startFakeSupabase(): Promise<{ url: string; stop: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://fake');

      // "who does this token belong to?" (getClaims asks this for HS256 tokens)
      if (url.pathname === '/auth/v1/user') {
        const token = String(req.headers.authorization ?? '').replace(/^Bearer /, '');
        const user = tokens.get(token);
        if (!user) return send(res, 403, { code: 403, error_code: 'bad_jwt', msg: 'invalid JWT' });
        return send(res, 200, { id: user.id, email: user.email, aud: 'authenticated', role: 'authenticated' });
      }

      // deleting an account (supabase.auth.admin.deleteUser, with the secret key)
      const account = url.pathname.match(/^\/auth\/v1\/admin\/users\/([0-9a-f-]+)$/i);
      if (account && req.method === 'DELETE') {
        if (brokenTables.has('auth.admin')) return send(res, 500, { code: 500, error_code: 'unexpected_failure', msg: 'broken on purpose' });
        const id = account[1]!;
        if (!authUsers.has(id)) return send(res, 404, { code: 404, error_code: 'user_not_found', msg: 'User not found' });
        deleteAccount(id);
        return send(res, 200, { id, aud: 'authenticated', role: 'authenticated' });
      }

      let body: unknown = undefined;
      try {
        body = raw ? JSON.parse(raw) : undefined;
      } catch {
        return send(res, 400, { message: 'bad JSON' });
      }

      const rpc = url.pathname.match(/^\/rest\/v1\/rpc\/([a-z_]+)$/);
      if (rpc) {
        handleRpc(req, res, rpc[1]!, body).catch((err) => {
          console.error('fake rpc failed:', err);
          send(res, 500, { message: 'fake rpc failed' });
        });
        return;
      }

      const rest = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
      if (rest) return handleRest(req, res, rest[1]!, url, body);

      send(res, 404, { message: `fake-supabase has no ${url.pathname}` });
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `http://127.0.0.1:${port}`,
    stop: () => new Promise((resolve) => {
      server.closeAllConnections();
      server.close(() => resolve());
    }),
  };
}

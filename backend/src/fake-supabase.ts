// A FAKE Supabase, only for tests (routes.test.ts). The real app never imports this file.
//
// Why: the route tests need a database, but the real Supabase project is shared by the whole
// team (and the live site), so tests must never write to it. This is a tiny web server on
// this computer that answers the same kind of requests supabase-js sends, with the tables
// kept in memory. Point SUPABASE_URL at it before db.ts is loaded, and the routes talk to it
// without knowing the difference.
//
// It only knows the little bit of Supabase our routes use:
//   /auth/v1/user          "is this login token real?" (what authenticateToken's getClaims asks)
//   /rest/v1/<table>       select / insert / update / delete, with eq, neq, in, is, lt, gte filters,
//                          order, limit, offset, a row count, and .single()
// and a few of the database's own rules (defaults, unique ids, foreign keys, and the checks in
// backend/sql/jobs.sql), with the same error codes Postgres gives (23505, 23503, 23514).
import http from 'node:http';
import { randomUUID } from 'node:crypto';

type Row = Record<string, unknown>;

// the "database": one list of rows per table
export const tables: Record<string, Row[]> = { profiles: [], jobs: [] };

// the ids that exist in auth.users (Supabase's own list of accounts). profiles.id must be one of
// these (the foreign key in profiles.sql). Delete an id here to fake a deleted account
export const authUsers = new Set<string>();

// login token -> who it belongs to. A token that isn't in here is refused, like an expired one
const tokens = new Map<string, { id: string; email: string | null }>();

// tables that answer every request with a 500, to test what a route does when the database fails
export const brokenTables = new Set<string>();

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
// to fake something changing between a route's update and its next question (routes.test.ts)
export const afterNextWrite: Record<string, () => void> = {};

// while a table has a promise here, answers to reads of it wait until the promise resolves:
// to keep a load "still running" for as long as a test needs (job-cache.test.ts)
export const holdReads: Record<string, Promise<void>> = {};

// how many reads of each table are being answered right now, and the most there ever were at
// once: to check that the server never runs two big loads at the same time
export const inFlight: Record<string, number> = {};
export const mostInFlight: Record<string, number> = {};

// empties everything between tests
export function resetFake() {
  for (const name of Object.keys(tables)) tables[name] = [];
  for (const list of [reads, afterNextRead, afterNextWrite, holdReads, inFlight, mostInFlight]) {
    for (const name of Object.keys(list)) delete list[name];
  }
  authUsers.clear();
  tokens.clear();
  brokenTables.clear();
  profileRaces.clear();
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
export function addProfile(id: string, fields: Row = {}) {
  const row = { ...profileDefaults(), id, email: null, ...fields };
  tables.profiles!.push(row);
  return row;
}

function profileDefaults(): Row {
  return {
    username: null, display_name: null, avatar_url: null, created_at: new Date().toISOString(),
    role: 'student', company_name: null, employer_verified: false,
  };
}

function jobDefaults(): Row {
  const now = new Date().toISOString();
  return {
    id: randomUUID(), location: null, setting: null, paid: null, pay_text: null, deadline: null,
    description: null, requirements: [], apply_url: null, posted_by: null, created_at: now,
    posted_at: now, external_id: null, status: 'pending', last_seen_at: null,
  };
}

// a Postgres-style error: what PostgREST sends back when the database refuses something
type DbError = { status: number; code: string; message: string };
const dbError = (status: number, code: string, message: string): DbError => ({ status, code, message });

// the rules the real tables have (profiles.sql, roles.sql, jobs.sql). Gives back an error, or null
const NOT_FOR_OUR_STUDENTS = /\b(ph\.?\s?d|doctoral|postdoctoral|post-?docs?|master['’]?s|mba|graduate|grad)\b/i;
function checkRow(table: string, row: Row): DbError | null {
  // Postgres can't store the "null" character \u0000, or half of an emoji (a lone surrogate),
  // in a text column: 22P05 (in text[] lists too)
  const texts = Object.values(row).flatMap((value) => Array.isArray(value) ? value : [value]);
  if (texts.some((value) => typeof value === 'string' && (value.includes('\u0000') || !value.isWellFormed()))) {
    return dbError(400, '22P05', 'unsupported Unicode escape sequence');
  }
  if (table === 'profiles') {
    if (!['student', 'employer', 'admin'].includes(row.role as string)) return dbError(400, '23514', 'profiles_role_check');
  }
  if (table === 'jobs') {
    if (typeof row.title !== 'string' || typeof row.organization !== 'string') return dbError(400, '23502', 'null value in a not-null column');
    if (!['internship', 'co-op', 'research', 'program'].includes(row.type as string)) return dbError(400, '23514', 'jobs_type_check');
    if (!['high-school', 'college', 'both'].includes(row.level as string)) return dbError(400, '23514', 'jobs_level_check');
    if (row.setting !== null && !['remote', 'hybrid', 'on-site'].includes(row.setting as string)) return dbError(400, '23514', 'jobs_setting_check');
    if (!['pending', 'open', 'closed'].includes(row.status as string)) return dbError(400, '23514', 'jobs_status_check');
    if (row.apply_url !== null && !/^https?:\/\//i.test(row.apply_url as string)) return dbError(400, '23514', 'jobs_apply_url_is_web_link');
    if (NOT_FOR_OUR_STUDENTS.test(row.title)) return dbError(400, '23514', 'jobs_title_for_our_students');
    const employerOk = row.source === 'employer' && row.posted_by !== null && row.external_id === null;
    const outsideOk = row.source !== 'employer' && row.posted_by === null && row.external_id !== null && row.apply_url !== null;
    if (!employerOk && !outsideOk) return dbError(400, '23514', 'jobs_check');
    if (row.posted_by !== null && !tables.profiles!.some((p) => p.id === row.posted_by)) return dbError(409, '23503', 'jobs_posted_by_fkey');
  }
  return null;
}

// does a row pass one filter from the address, like  status=eq.open  or  id=in.(a,b)?
// "or" is special:  or=(deadline.is.null,deadline.gte.2026-11-30)  passes if any part does
function passes(row: Row, column: string, expression: string): boolean {
  if (column === 'or') return orParts(expression).some(({ column: c, expression: e }) => passes(row, c, e));
  const dot = expression.indexOf('.');
  const op = expression.slice(0, dot);
  const value = expression.slice(dot + 1);
  const cell = row[column];
  const text = cell === null || cell === undefined ? null : String(cell);
  switch (op) {
    case 'eq': return text === value;
    // like Postgres: a null cell is never "not equal" to anything (null <> 'x' isn't true)
    case 'neq': return text !== null && text !== value;
    case 'in': return value.replace(/^\(|\)$/g, '').split(',').includes(text ?? '');
    case 'is': return value === 'null' ? cell === null || cell === undefined : text === value;
    case 'lt': return text !== null && text < value;
    case 'gte': return text !== null && text >= value;
    // ilike: * or % is "anything", and upper/lower case doesn't matter
    case 'ilike': {
      if (text === null) return false;
      const pattern = value.split(/[*%]/).map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*');
      return new RegExp(`^${pattern}$`, 'is').test(text);
    }
    default: throw new Error(`fake-supabase doesn't know the filter "${op}" (add it)`);
  }
}

// the parts of an "or" filter: "(a.is.null,b.gte.2026-01-01)" -> [{ column: 'a', expression: 'is.null' }, ...]
// (good enough for our routes: they never put a comma inside a value)
function orParts(expression: string) {
  return expression.replace(/^\(|\)$/g, '').split(',').map((part) => {
    const dot = part.indexOf('.');
    return { column: part.slice(0, dot), expression: part.slice(dot + 1) };
  });
}

// the columns each fake table has (the same as the real ones in backend/sql/). A route that asks
// for any other column gets the same 400 error (42703) the real database gives, so a typo, or a
// column from a .sql file nobody ran, fails the tests instead of only failing on the live site
const COLUMNS: Record<string, string[]> = {
  profiles: ['id', 'email', ...Object.keys(profileDefaults())],
  // (ai_*: jobs.sql step 8)
  jobs: ['title', 'organization', 'type', 'level', 'source', 'ai_majors', 'ai_skills', 'ai_tagged_at', ...Object.keys(jobDefaults())],
};
function unknownColumn(table: string, columns: string[]): string | null {
  const known = COLUMNS[table];
  if (!known) return null;
  return columns.find((column) => !known.includes(column)) ?? null;
}

// only the asked-for columns, like  select=id,title
function pick(row: Row, select: string | null): Row {
  if (!select || select === '*') return { ...row };
  const out: Row = {};
  for (const column of select.split(',')) out[column] = row[column] ?? null;
  return out;
}

// sorts like  order=created_at.desc,id.asc
function sortRows(rows: Row[], order: string | null) {
  if (!order) return rows;
  const keys = order.split(',').map((part) => {
    const [column, direction] = part.split('.');
    return { column: column!, desc: direction === 'desc' };
  });
  return [...rows].sort((a, b) => {
    for (const { column, desc } of keys) {
      const x = String(a[column] ?? '');
      const y = String(b[column] ?? '');
      if (x !== y) return (x < y ? -1 : 1) * (desc ? -1 : 1);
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

  // every column the request names (to read, filter, sort, or write) has to exist
  const named = [
    ...(select && select !== '*' ? select.split(',') : []),
    ...filters.flatMap(([column, expression]) => column === 'or' ? orParts(expression).map((part) => part.column) : [column]),
    ...(params.get('order') ?? '').split(',').filter(Boolean).map((part) => part.split('.')[0]!),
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
    const added: Row[] = [];
    for (const fields of list) {
      const row = { ...(table === 'profiles' ? profileDefaults() : table === 'jobs' ? jobDefaults() : {}), ...fields };
      if (table === 'profiles') {
        if (!authUsers.has(row.id as string)) return send(res, 409, dbError(409, '23503', 'profiles_id_fkey'));
        if (rows.some((other) => other.id === row.id)) return send(res, 409, dbError(409, '23505', 'profiles_pkey'));
      }
      const problem = checkRow(table, row);
      if (problem) return send(res, problem.status, problem);
      added.push(row);
    }
    rows.push(...added);
    return wantsRows ? answer(201, added) : send(res, 201, undefined);
  }

  if (req.method === 'PATCH') {
    const changed: Row[] = [];
    for (const row of rows.filter(matches)) {
      const updated = { ...row, ...(body as Row) };
      const problem = checkRow(table, updated);
      if (problem) return send(res, problem.status, problem);
      changed.push(updated);
    }
    // only save once every row passed the rules (like a real transaction)
    for (const updated of changed) {
      const index = rows.findIndex((row) => row.id === updated.id);
      rows[index] = updated;
    }
    // something else changes right after this update (afterNextWrite), before the route goes on
    const hook = afterNextWrite[table] as (() => void) | undefined;
    if (hook) {
      delete afterNextWrite[table];
      try { hook(); } catch (err) { console.error('afterNextWrite hook failed:', err); }
    }
    return wantsRows ? answer(200, changed) : send(res, 204, undefined);
  }

  if (req.method === 'DELETE') {
    const removed = rows.filter(matches);
    tables[table] = rows.filter((row) => !matches(row));
    return wantsRows ? answer(200, removed) : send(res, 204, undefined);
  }

  return send(res, 405, { message: 'method not allowed' });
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

      const rest = url.pathname.match(/^\/rest\/v1\/([a-z_]+)$/);
      if (rest) {
        let body: unknown = undefined;
        try {
          body = raw ? JSON.parse(raw) : undefined;
        } catch {
          return send(res, 400, { message: 'bad JSON' });
        }
        return handleRest(req, res, rest[1]!, url, body);
      }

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

// Tests for AI tagging (ai-tags.ts): one odd job post can't stop tagging for the others, a post
// the AI skips is asked about again, and the service's "no" stops a run. Made-up jobs and a
// stand-in AI service only: nothing goes to the real database or to any AI.
// run them:   cd backend  &&  npm test
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// Settings ai-tags.ts reads when it's loaded, so they're set first. The database address and key
// are fake (db.ts needs them to start, but the test swaps in its own table below)
process.env.SUPABASE_URL ??= 'http://localhost:54321';
process.env.SUPABASE_SECRET_KEY ??= 'not-a-real-key';
process.env.AI_API_KEY = 'test-key';
process.env.AI_BASE_URL = 'http://127.0.0.1:9';   // http is only allowed for this computer
process.env.AI_WAIT_MS = '0';                        // no waiting between requests
process.env.AI_TIMEOUT_MS = '200';                   // a "slow" post gives up after 0.2 seconds
const { tagNewJobs, readTags } = await import('./ai-tags.js');
const { supabase } = await import('./db.js');

// ---------- a stand-in jobs table ----------
type Row = { id: string; title: string; organization: string; description: string | null; requirements: string[];
  status: string; ai_majors: string[] | null; ai_skills: string[] | null; ai_tagged_at: string | null };
let rows: Row[] = [];
const job = (title: string): Row => ({ id: title, title, organization: 'Example Co', description: 'Uses Python every day.',
  requirements: [], status: 'open', ai_majors: null, ai_skills: null, ai_tagged_at: null });

// Just the calls tagNewJobs makes: select ... eq ... is ... order ... limit, and update ... eq
(supabase as unknown as { from: unknown }).from = () => {
  const where: [string, unknown][] = [];
  let changes: Partial<Row> | null = null;
  let most = Infinity;
  const query = {
    select: () => query,
    eq: (column: string, value: unknown) => { where.push([column, value]); return query; },
    is: (column: string, value: unknown) => { where.push([column, value]); return query; },
    order: () => query,
    limit: (n: number) => { most = n; return query; },
    update: (values: Partial<Row>) => { changes = values; return query; },
    then: (done: (result: { data: Row[] | null; error: null }) => void) => {
      const matching = rows.filter((row) => where.every(([column, value]) => row[column as keyof Row] === value));
      if (changes) {
        for (const row of matching) Object.assign(row, changes);
        return done({ data: null, error: null });
      }
      return done({ data: matching.slice(0, most).map((row) => ({ ...row })), error: null });
    },
  };
  return query;
};

// ---------- a stand-in AI service ----------
// It answers "Computer Science" and "Python" for every post, except posts whose title says:
//   SLOW    never answers (the request times out)
//   BROKEN  the whole request gets "HTTP 503"
//   SHY     left out of the answer when it isn't asked about alone
//   GARBLED the whole answer isn't JSON
let requests: { titles: string[]; body: Record<string, unknown> }[] = [];
let serviceSays: number | null = null;   // a status code for EVERY request (like 429), or null
const ok = (body: string) => new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
globalThis.fetch = (async (_url: string, init: RequestInit) => {
  const body = JSON.parse(String(init.body)) as { messages: { content: string }[] };
  const titles = [...body.messages[1]!.content.matchAll(/<<<post \d+ [0-9a-f]+>>>\nTitle: (.*)/g)].map((m) => m[1]!);
  requests.push({ titles, body });
  if (serviceSays !== null) return new Response('{}', { status: serviceSays });
  if (titles.some((t) => t.includes('BROKEN'))) return new Response('{}', { status: 503 });
  if (titles.some((t) => t.includes('GARBLED'))) return ok('<html>not json</html>');
  if (titles.some((t) => t.includes('SLOW'))) {
    return new Promise((_, fail) => init.signal!.addEventListener('abort', () => fail(init.signal!.reason)));
  }
  const jobs = titles.flatMap((t, i) => (t.includes('SHY') && titles.length > 1 ? [] : [{ n: i + 1, majors: ['Computer Science'], skills: ['Python'] }]));
  return ok(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ jobs }) } }] }));
}) as typeof fetch;

beforeEach(() => {
  rows = [];
  requests = [];
  serviceSays = null;
  process.env.AI_BASE_URL = 'http://127.0.0.1:9';
});
const tagged = () => rows.filter((r) => r.ai_tagged_at !== null).map((r) => r.title);

test('a post that times out or breaks the service doesn\'t stop the other posts', async () => {
  rows = Array.from({ length: 25 }, (_, i) => job(`Intern ${i + 1}`));
  rows.splice(12, 0, job('SLOW Intern'));
  rows.splice(20, 0, job('BROKEN Intern'));
  assert.equal(await tagNewJobs(), 27);
  // every normal post got its tags...
  for (const row of rows.filter((r) => !/SLOW|BROKEN/.test(r.title))) {
    assert.deepEqual([row.ai_majors, row.ai_skills], [['Computer Science'], ['Python']], row.title);
  }
  // ...and the two odd ones were set aside with no tags, so they don't block the next run
  for (const title of ['SLOW Intern', 'BROKEN Intern']) {
    const row = rows.find((r) => r.title === title)!;
    assert.deepEqual([row.ai_majors, row.ai_skills, row.ai_tagged_at !== null], [[], [], true], title);
  }
  requests = [];
  assert.equal(await tagNewJobs(), 0);
  assert.equal(requests.length, 0);
});

test('an answer that isn\'t JSON is handled like one that can\'t be read', async () => {
  rows = [job('Intern A'), job('GARBLED Intern'), job('Intern B')];
  assert.equal(await tagNewJobs(), 3);
  assert.deepEqual(rows.find((r) => r.title === 'Intern A')!.ai_majors, ['Computer Science']);
  assert.deepEqual(rows.find((r) => r.title === 'GARBLED Intern')!.ai_majors, []);
});

test('a post the answer leaves out is asked about again on its own', async () => {
  rows = [job('Intern A'), job('SHY Intern'), job('Intern B')];
  assert.equal(await tagNewJobs(), 3);
  assert.deepEqual(requests.map((r) => r.titles), [['Intern A', 'SHY Intern', 'Intern B'], ['SHY Intern']]);
  assert.deepEqual(rows.find((r) => r.title === 'SHY Intern')!.ai_majors, ['Computer Science']);
});

test('"no" from the service (429 used up, 401/403 key) stops the run, and nothing is saved', async () => {
  for (const status of [429, 401, 403]) {
    rows = [job('Intern A'), job('Intern B')];
    requests = [];
    serviceSays = status;
    assert.equal(await tagNewJobs(), 0, String(status));
    assert.equal(requests.length, 1, String(status));
    assert.deepEqual(tagged(), [], String(status));
  }
});

test('the service down for several requests in a row stops the run, and those jobs wait for the next one', async () => {
  rows = Array.from({ length: 12 }, (_, i) => job(`Intern ${i + 1}`));
  // the first request (10 jobs) works, then the service breaks
  let calls = 0;
  const real = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => (++calls === 1 ? real(url, init) : new Response('{}', { status: 503 }))) as typeof fetch;
  try {
    assert.equal(await tagNewJobs(), 10);
  } finally {
    globalThis.fetch = real;
  }
  // 1 good request + 3 failed ones in a row, then it stopped
  assert.equal(calls, 4);
  // the 2 jobs the broken service couldn't answer were NOT set aside: they're still untagged
  assert.deepEqual(rows.filter((r) => r.ai_tagged_at === null).map((r) => r.title), ['Intern 11', 'Intern 12']);
});

test('each request has a size limit, and the key only goes to an https address', async () => {
  rows = [job('Intern A'), job('Intern B')];
  await tagNewJobs();
  assert.equal(requests[0]!.body.max_tokens, 2000);
  assert.equal(requests[0]!.body.temperature, 0);
  rows = [job('Intern C')];
  requests = [];
  process.env.AI_BASE_URL = 'http://example.com/v1';
  assert.equal(await tagNewJobs(), 0);
  assert.equal(requests.length, 0);
  assert.equal(rows[0]!.ai_tagged_at, null);
});

test('readTags keeps only majors from the list and short skill names', () => {
  // in a ```json fence, a made-up major, a skill with HTML in it, one that's too long, and post 9 of 2
  const answer = '```json\n' + JSON.stringify({ jobs: [
    { n: 1, majors: ['Computer Science', 'Astrology'], skills: ['Python', '<b>SQL</b>', 'x'.repeat(50)] },
    { n: 9, majors: ['Biology'] },
  ] }) + '\n```';
  const tags = readTags(answer, 2);
  assert.deepEqual([...tags.keys()], [1]);
  // < and > are taken out (a / stays, for skills like "CI/CD"), and the 50-letter one is dropped
  assert.deepEqual(tags.get(1), { majors: ['Computer Science'], skills: ['Python', 'bSQL/b'] });
  assert.equal(readTags('not json', 1).size, 0);
});

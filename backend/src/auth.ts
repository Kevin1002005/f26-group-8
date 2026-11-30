// Routes about your own account, under /api/auth (see app.ts). Every route here needs you to be
// logged in: the frontend sends your Supabase token as  Authorization: Bearer <token>.
//   GET /api/auth/me    who you are -> { id, email, username, display_name, avatar_url,
//                                        role, company_name, employer_verified }
//                       the first time you call it, it makes your row in the profiles table
//   POST /api/auth/employer-request   body { company_name }   (plans.md Task JB4)
//                       turns a student account into an employer account -> { profile }
//                       the employer's jobs stay hidden until an admin verifies them
//                       (verify_employer in backend/sql/roles.sql)
//
// (plans.md Task S5 deleted the old /auth/signup and /auth/login routes, along with bcrypt and
// jsonwebtoken. Supabase handles signing up and logging in now: Google, or email and password.)
import express from 'express';
import { supabase } from './db.js';
import { authenticateToken, type TokenPayload } from './middleware.js';

const router = express.Router();

// every route in this file: log in first (authenticateToken answers 401 if you aren't)
router.use(authenticateToken);

// the profile columns we send back. role, company_name and employer_verified come from
// backend/sql/roles.sql: the frontend needs the role to know which buttons to show
// (the backend still checks the role itself on every route, with requireRole)
const PROFILE_COLUMNS = 'id, email, username, display_name, avatar_url, role, company_name, employer_verified';

// what a row from PROFILE_COLUMNS looks like
export type Profile = {
  id: string;
  email: string | null;
  username: string | null;
  display_name: string | null;
  avatar_url: string | null;
  role: 'student' | 'employer' | 'admin';
  company_name: string | null;
  employer_verified: boolean;
};

// the answers findOrCreateProfile can give
type ProfileResult =
  | { profile: Profile }
  | { problem: 'gone' }       // the login doesn't exist anymore (see the 23503 note below)
  | { problem: 'database' };  // something went wrong talking to Supabase

// S4c and S4d: finds your profile, or makes it if this is your first visit.
// it's its own function (not inside the route) so other routes in this file can use it too.
async function findOrCreateProfile(user: TokenPayload): Promise<ProfileResult> {
  // .maybeSingle() gives null (not an error) when there's no row yet
  const { data: found, error: findError } = await supabase
    .from('profiles')
    .select(PROFILE_COLUMNS)
    .eq('id', user.id)
    .maybeSingle();

  if (findError) {
    // the real reason goes to our terminal, the client only sees a generic message
    console.error('profile lookup failed:', findError);
    return { problem: 'database' };
  }
  if (found) return { profile: found as Profile };

  // first visit: make the row. we only fill in id and email. everything else starts empty,
  // and the defaults in roles.sql make you a 'student' who isn't a verified employer.
  // .select().single() gives us back the new row, so we can send it to the frontend
  const { data: made, error: insertError } = await supabase
    .from('profiles')
    .insert({ id: user.id, email: user.email })
    .select(PROFILE_COLUMNS)
    .single();

  if (!insertError) return { profile: made as Profile };

  // S4d: 23505 = "unique violation": the row is already there. that happens when two first
  // visits arrive at the same moment (e.g. two tabs): both looked, both saw no row, and the
  // other one inserted first. that's not really an error, so look the row up again
  if (insertError.code === '23505') {
    const { data: again, error: againError } = await supabase
      .from('profiles')
      .select(PROFILE_COLUMNS)
      .eq('id', user.id)
      .maybeSingle();

    if (againError || !again) {
      console.error('profile lookup after a duplicate insert failed:', againError);
      return { problem: 'database' };
    }
    return { profile: again as Profile };
  }

  // 23503 = "foreign key violation": profiles.id has to match a user in auth.users, and this
  // one isn't there anymore. that happens when an account was just deleted but its token
  // hasn't expired yet. the right answer is "log in again", not "server error"
  if (insertError.code === '23503') {
    return { problem: 'gone' };
  }

  console.error('profile insert failed:', insertError);
  return { problem: 'database' };
}


// S4b: GET /api/auth/me
router.get('/me', async (req, res) => {
  // req.user is always there on this route: router.use(authenticateToken) above set it
  const result = await findOrCreateProfile(req.user!);

  if ('problem' in result) {
    if (result.problem === 'gone') {
      return res.status(401).json({ error: 'Not logged in' });
    }
    return res.status(500).json({ error: 'Database error' });
  }

  // the profile itself, not wrapped in { profile }: that's the shape in the shared contract
  res.json(result.profile);
});


// JB4: the longest company name we accept (letters, not bytes)
const MOST_COMPANY_LETTERS = 100;

// JB4a: POST /api/auth/employer-request  body { company_name }
// a student says "I'm hiring for this company". Their account becomes an employer account
// right away, but employer_verified stays false, so every job they post stays 'pending'
// (hidden from students) until an admin checks the company is real and runs verify_employer.
// that's why anyone can ask: a fake company can't reach students without an admin's OK.
router.post('/employer-request', async (req, res) => {
  const name = req.body?.company_name;
  if (typeof name !== 'string') {
    return res.status(400).json({ error: 'Company name is required' });
  }
  // half of an emoji on its own (a "lone surrogate") can't be stored by Postgres: say so,
  // instead of letting the database fail with a 500
  if (!name.isWellFormed()) {
    return res.status(400).json({ error: 'The company name has a character we can\'t save. Try typing it again' });
  }

  // tidy it up the way it'll be shown on job listings:
  // normalize('NFC') joins an accent typed separately onto its letter, the first replace removes
  // invisible characters ("default ignorable" in Unicode: zero-width spaces, the ones that flip
  // text right-to-left, fillers..., which could make a name look like another company's) except
  // the zero-width joiner and non-joiner (‌, ‍: emoji and some languages need them, the
  // same rule as jobs.ts), the second turns control characters (\p{Cc}, like a tab) into spaces,
  // and the third turns runs of spaces into one
  const companyName = name.normalize('NFC')
    .replace(/(?![‌‍])\p{Default_Ignorable_Code_Point}/gu, '')
    .replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim();
  // a name that's only those two joiners looks empty on screen, so it counts as empty
  if (companyName.replace(/\p{Default_Ignorable_Code_Point}/gu, '').trim() === '') {
    return res.status(400).json({ error: 'Company name is required' });
  }
  // Array.from counts letters (an emoji is one letter here, but two in .length)
  if (Array.from(companyName).length > MOST_COMPANY_LETTERS) {
    return res.status(400).json({ error: `Company name can be at most ${MOST_COMPANY_LETTERS} letters` });
  }

  // someone might ask before GET /api/auth/me ever made their profile (e.g. the frontend sends
  // this right after the Google redirect), so make sure the row exists first
  const found = await findOrCreateProfile(req.user!);
  if ('problem' in found) {
    if (found.problem === 'gone') {
      return res.status(401).json({ error: 'Not logged in' });
    }
    return res.status(500).json({ error: 'Database error' });
  }

  // only a student can ask. the role check is INSIDE the update (.eq('role', 'student')), not a
  // separate look-then-change, so it can't be fooled by two requests at once. it also means this
  // route can never touch an admin (or an employer who was already verified).
  // we only ever write 'employer' here: no request can make anyone an admin
  const { data: updated, error } = await supabase
    .from('profiles')
    .update({ role: 'employer', company_name: companyName, employer_verified: false })
    .eq('id', req.user!.id)
    .eq('role', 'student')
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    console.error('employer request failed:', error);
    return res.status(500).json({ error: 'Database error' });
  }

  // no row changed: the profile is there (we just made sure), so its role isn't 'student'
  if (!updated) {
    return res.status(409).json({ error: 'Only student accounts can ask to become an employer' });
  }

  res.json({ profile: updated as Profile });
});

export default router;

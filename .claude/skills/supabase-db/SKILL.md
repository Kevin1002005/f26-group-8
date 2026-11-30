---
name: supabase-db
description: How this backend talks to Supabase (Postgres) through the shared client in backend/src/db.ts, including the profiles and jobs tables, env vars, and query/error conventions. Use when writing or debugging database queries, adding tables, or working on "create actual database" tasks.
---

# Supabase database

## Client

`backend/src/db.ts` exports one shared client:

```ts
import { supabase } from './db.js';   // keep the .js extension: ESM + tsx
```

It uses `SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `backend/secrets.env`. The secret key bypasses Row Level Security, so only use it on the server and never send it to the frontend.

## Tables

Every table is set up by a file in `backend/sql/` (pasted into Supabase -> SQL Editor by hand).
Each file's comments say what it's for and which file has to run first. The main ones:

| table | file | notes |
|---|---|---|
| `profiles` | `profiles.sql` + `roles.sql` | one row per logged-in person, `id` = `auth.users.id`. `role` is `student` / `employer` / `admin`. `GET /api/auth/me` makes the row on the first visit |
| `jobs` | `jobs.sql` | imported and employer-posted jobs. Only `status = 'open'` is shown to students |
| `applications`, `resumes`, `student_profiles`, `posts`... | their own `.sql` files | each student's own data |

Logging in is Supabase Auth, so there are no passwords in our tables. The old `users` table
(password hashes) is removed by `drop-old-users.sql`.

The repo has no migrations tool. Write any SQL out for the user to run instead of assuming it has been applied.

## Query conventions (match `backend/src/auth.ts` and `jobs.ts`)

```ts
const { data, error } = await supabase
  .from('profiles')
  .select('id, role')
  .eq('id', req.user!.id)
  .maybeSingle();          // null instead of an error when 0 rows

if (error) {
  console.error('profile lookup failed:', error);   // the real reason, for our terminal
  return res.status(500).json({ error: 'Database error' });
}
```

- Always destructure `{ data, error }` and check `error` first.
- Use `.maybeSingle()` for "find one or none" lookups.
- Return generic error messages to the client and don't leak `error.message`.
- Postgres code `23505` means a duplicate key, `23503` a missing row a foreign key points at, `23514` a failed check rule.
- The secret key skips RLS, so a route that should only touch the caller's own rows must filter by `req.user.id` itself.

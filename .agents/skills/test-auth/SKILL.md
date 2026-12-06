---
name: test-auth
description: Test the backend's login check (authenticateToken, requireRole) and the account routes (GET /api/auth/me, POST /api/auth/employer-request), with the automated tests and with curl against the running server. Use when asked to test, check, or debug logging in, tokens, roles, profiles, or authenticateToken.
---

# Test logging in and the account routes

Logging in is Supabase Auth (Google only, since 2026-12-06), done by the frontend. The backend
never sees a password: it only checks the Supabase token the frontend sends as
`Authorization: Bearer <token>` (`authenticateToken` in `backend/src/middleware.ts`).
The old `/auth/signup`, `/auth/login`, and `JWT_KEY` were deleted in `backend/plans.md` Task S5.

## 1. The automated tests (start here)

```bash
cd backend && npm test
```

`src/routes.test.ts` runs the real routes against a fake Supabase (`src/fake-supabase.ts`), so it
never touches the team's real database. It covers 401s, first-visit profile creation, roles, and
the employer/admin job routes. Add a test there for any new account or role rule.

## 2. curl against the running server (no token needed)

Start the backend first (see the `run-app` skill). These never reach the database:

| Request | Expected |
|---|---|
| `GET /api/auth/me` with no `Authorization` header | `401 {"error":"Not logged in"}` |
| `GET /api/auth/me` with `Authorization: Bearer garbage` | `401 {"error":"Not logged in"}` |
| `POST /auth/login` (old path) | `404` |

## 3. With a real login (only when the user asks)

A real token comes from the browser: log in on the site, then in the browser console run
`(await supabase.auth.getSession()).data.session.access_token`, or ask the user to paste one.
Calling `GET /api/auth/me` with it creates that person's row in the REAL `profiles` table, so
only do this with the user's own test account, and never with someone else's token.

```bash
curl -s http://localhost:3000/api/auth/me -H "Authorization: Bearer $TOKEN"
```

Expected: `200` with `{ id, email, username, display_name, avatar_url, role, company_name, employer_verified }`.

## Windows note

In PowerShell, `curl` is an alias for `Invoke-WebRequest`. Use `curl.exe`, or run the commands in Git Bash.

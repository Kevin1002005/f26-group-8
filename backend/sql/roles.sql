-- plans.md Task R1. Paste this whole file into Supabase -> SQL Editor -> Run.
-- Run it AFTER jobs.sql (the setup order in DEVELOPMENT.md), and employer-portal.sql after it.
-- Safe to run more than once: "if not exists" / "create or replace" skip or redo what's already there.


-- 1. R1a: three new columns on profiles.
-- every existing profile gets role 'student' and employer_verified false from the defaults.
alter table public.profiles
  add column if not exists role text not null default 'student'
    check (role in ('student', 'employer', 'admin')),
  add column if not exists company_name text,          -- only filled in for employers (JB4)
  add column if not exists employer_verified boolean not null default false;

-- why it's safe to keep role on profiles: profiles has a "read own profile" policy but
-- NO update policy, so nobody can change their own role with the publishable key.
-- if someone adds an "update own profile" policy later (e.g. for edit profile),
-- it must not let people change role, company_name or employer_verified,
-- or anyone could make themselves an admin.


-- 2. R1b: an admin runs this to verify an employer.
-- CHANGED 2026-12-05 (the employer portal, decision D26): it used to mark the employer as verified
-- AND open every job they posted that was waiting, without anyone reading those jobs. Now verifying
-- opens nothing: an admin approves each listing on its own. It hands the work to
-- set_employer_status in employer-portal.sql (which also writes the admin log), so this is the
-- same body as there: running this file again can't bring the old "opens every job" version back.
-- (Postgres only looks for set_employer_status when this runs, so it's fine that employer-portal.sql
-- comes later in the setup order. Run before that file exists, it fails instead of opening anything)
create or replace function public.verify_employer(employer_id uuid)
returns void
language plpgsql
-- an empty search_path means every name below has to say "public." in front,
-- so nobody can trick the function into using a different table or function with the same name.
set search_path = ''
as $$
begin
  perform public.set_employer_status(employer_id, 'verified');
end;
$$;


-- 3. R1c: only admins in the SQL Editor (and our backend's secret key) may run it.
-- Supabase lets anon and authenticated run new functions by default, through
-- <SUPABASE_URL>/rest/v1/rpc/verify_employer.
-- today that call would fail anyway: the function runs with the CALLER's permissions,
-- and RLS (no update policies on profiles or jobs) stops them changing anything.
-- this revoke is a second lock in case that ever changes. NEVER add "security definer"
-- to the function without it: that makes it run with full permissions for whoever calls it,
-- and then any employer really could verify themselves.
-- "public" here means "everyone", not the public schema.
revoke execute on function public.verify_employer(uuid) from public, anon, authenticated;


-- how to use it (don't run these with the rest of the file):
--
--   verify an employer: find their id in Table Editor -> profiles, then
--     select public.verify_employer('paste-their-id-here');
--   (or set_employer_status, which can also reject or suspend: see the end of employer-portal.sql.
--   Either way their listings stay as they are until an admin approves each one)
--
--   make someone an admin: only ever by hand, here in the SQL Editor
--     update public.profiles set role = 'admin' where id = 'paste-their-id-here';

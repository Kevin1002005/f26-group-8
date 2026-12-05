-- The employer portal: employer accounts, company profiles, listing review, reports, and Apply-press
-- counts (the employer team's decisions D1-D27, 2026-12-05).
-- Paste this whole file into Supabase -> SQL Editor -> Run, AFTER profiles.sql, jobs.sql, roles.sql
-- and applications.sql (DEVELOPMENT.md setup step 7). Safe to run more than once: "if not exists",
-- "create or replace" and "drop ... if exists" skip or redo what's already there.
--
-- Run it BEFORE the server code that uses it goes live (Render), and run it again whenever it
-- changes. From now on an employer listing can only be open once an admin has approved that exact
-- version of it: the old "a verified employer's post opens right away" route fails on purpose.
--
-- The same locks as the rest of backend/sql:
--   - new tables: RLS on and NO policies. Only our backend reads and writes them, with the secret
--     key (which skips RLS), so the publishable key in the browser can't read or change them
--   - new functions run with the CALLER's permissions (never "security definer") and are revoked
--     from public, anon and authenticated (step 14), the same as verify_employer in roles.sql.
--     With "security definer", anyone allowed to call one could verify themselves


-- 1. the employer account's state:
--      awaiting   asked to post, waiting for an admin to check the organization
--      verified   an admin checked it (their listings still need approving one by one)
--      rejected   an admin said no, with a reason (employer_note); they may fix it and ask again
--      suspended  stopped by an admin: read-only, every listing taken down, can't ask again
-- employer_verified (roles.sql) stays, and the trigger below keeps it in step: it's true exactly
-- when employer_status is 'verified'
alter table public.profiles
  add column if not exists employer_status text check (employer_status in ('awaiting', 'verified', 'rejected', 'suspended')),
  add column if not exists employer_note text check (char_length(employer_note) <= 500),   -- the admin's reason, shown to the employer
  add column if not exists employer_requested_at timestamptz,   -- when they last asked (asking again: once a day)
  add column if not exists employer_reviewed_at timestamptz;    -- when an admin last set their state
-- employers that already exist: verified ones stay verified, the rest are waiting
update public.profiles
   set employer_status = case when employer_verified then 'verified' else 'awaiting' end,
       employer_requested_at = coalesce(employer_requested_at, created_at)
 where role = 'employer' and employer_status is null;

-- Keeps employer_status and employer_verified in step, on every insert and update of a profile.
-- Older code (and anything typed by hand) only writes employer_verified: then the state follows it.
-- But a write to employer_verified NEVER changes a 'suspended' account (the security review): a
-- suspension is only lifted by setting employer_status itself (set_employer_status below)
create or replace function public.profiles_keep_employer_status()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    -- a row made with only employer_verified (an old script, or the SQL Editor): follow it
    if new.employer_status is null and new.employer_verified then
      new.employer_status := 'verified';
    end if;
  elsif new.employer_verified is distinct from old.employer_verified
        and new.employer_status is not distinct from old.employer_status
        and old.employer_status is distinct from 'suspended' then
    new.employer_status := case when new.employer_verified then 'verified' else 'awaiting' end;
  end if;
  -- only employers have a state, and a new one starts out awaiting
  new.employer_status := case when new.role = 'employer' then coalesce(new.employer_status, 'awaiting') end;
  new.employer_verified := coalesce(new.employer_status = 'verified', false);
  return new;
end;
$$;
drop trigger if exists profiles_keep_employer_status on public.profiles;
create trigger profiles_keep_employer_status before insert or update on public.profiles
  for each row execute function public.profiles_keep_employer_status();


-- 2. the company profile, one per employer account. The name stays on profiles.company_name
-- (/api/auth/me reads it there, and each listing copies it as its organization).
-- Shown to students: website (its domain), description ("About"), headquarters.
-- Only ScoutSearch sees: contact name, business email (typed by the employer and checked by
-- nobody, so admins check the CONFIRMED login email instead), and phone
create table if not exists public.employer_profiles (
  employer_id    uuid primary key references public.profiles(id) on delete cascade,
  -- "a page that shows your organization": their own site, Google Maps, Yelp, a campus page...
  website        text check (char_length(website) <= 200 and website ~* '^https://'),
  industry       text check (char_length(industry) <= 100),
  description    text check (char_length(description) <= 2000),
  company_size   text check (company_size in ('1-10', '11-50', '51-200', '201-500', '501-1000', '1001-5000', '5001+')),
  headquarters   text check (char_length(headquarters) <= 200),   -- city, state
  contact_name   text check (char_length(contact_name) <= 100),
  business_email text check (char_length(business_email) <= 254 and business_email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contact_phone  text check (contact_phone ~ '^[0-9+(). -]{7,30}$'),
  -- when they ticked "I'm 18 or older, I'm allowed to post for this organization, and I'll follow
  -- these rules" (POST /api/auth/employer-request)
  attested_at    timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
alter table public.employer_profiles enable row level security;


-- 3. listing fields (decision D16). All optional or with a default, so imported jobs and the
-- importer never notice them
alter table public.jobs
  add column if not exists department text check (char_length(department) <= 100),
  add column if not exists responsibilities text[] not null default '{}' check (cardinality(responsibilities) <= 20),
  add column if not exists skills text[] not null default '{}' check (cardinality(skills) <= 30),
  add column if not exists employment_type text check (employment_type in ('full-time', 'part-time', 'contract')),
  add column if not exists start_date date,
  add column if not exists end_date date,
  add column if not exists pay_min numeric(10, 2) check (pay_min >= 0),
  add column if not exists pay_max numeric(10, 2) check (pay_max <= 1000000),
  add column if not exists pay_period text check (pay_period in ('hour', 'week', 'month', 'year', 'total')),
  add column if not exists benefits text[] not null default '{}' check (cardinality(benefits) <= 20),
  add column if not exists coop_term text check (char_length(coop_term) <= 50),
  add column if not exists duration_weeks smallint check (duration_weeks between 1 and 104),
  add column if not exists eligible_majors text[] not null default '{}' check (cardinality(eligible_majors) <= 40),
  add column if not exists eligible_years text[] not null default '{}' check (eligible_years <@ array[
    'grade-9', 'grade-10', 'grade-11', 'grade-12', 'first-year', 'second-year', 'third-year', 'fourth-year', 'fifth-year']),
  add column if not exists min_age smallint check (min_age between 13 and 21),
  add column if not exists min_experience_years smallint check (min_experience_years between 0 and 15),
  add column if not exists schedule text check (char_length(schedule) <= 200),
  add column if not exists apply_instructions text check (char_length(apply_instructions) <= 2000),
  add column if not exists required_documents text[] not null default '{}' check (required_documents <@ array[
    'resume', 'cover-letter', 'transcript', 'portfolio', 'references', 'writing-sample']);


-- 4. review. An admin approves every employer listing, one version at a time. version goes up by
-- one whenever anything students read changes (step 7). Compare versions, not edited_at: Postgres
-- keeps microseconds and JavaScript dates don't, so a time sent back from the browser wouldn't match
alter table public.jobs
  add column if not exists version integer not null default 1,
  add column if not exists approved_version integer,
  add column if not exists submitted_at timestamptz,   -- last sent for review (the queue's order)
  add column if not exists edited_at timestamptz,      -- last change students would see (for display)
  add column if not exists approved_at timestamptz,    -- last approval (reopening after 90 days needs a new one)
  add column if not exists reviewed_at timestamptz,
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists review_note text check (char_length(review_note) <= 500);   -- shown to the employer
-- employer listings already open or closed count as approved as they are. Only test listings exist
-- today; to read them first: select id, title from public.jobs where source = 'employer' and status = 'open';
update public.jobs set approved_version = version, approved_at = coalesce(approved_at, posted_at, created_at)
 where source = 'employer' and status in ('open', 'closed') and approved_version is null;
update public.jobs set edited_at = created_at where source = 'employer' and edited_at is null;
update public.jobs set submitted_at = created_at where source = 'employer' and status <> 'draft' and submitted_at is null;


-- 5. statuses (backend/src/job-status.ts says who can reach each one):
--   draft     only its employer sees it
--   pending   waiting for an admin's review
--   open      live: listed on Opportunities
--   paused    stopped by its employer: not listed; a saved link still answers, with no Apply link
--   closed    over: not listed; a saved link still answers, with no Apply link
--   rejected  needs changes, or taken down by an admin: hidden everywhere
-- jobs_status_check is the name Postgres gave the rule in jobs.sql step 1
alter table public.jobs drop constraint if exists jobs_status_check;
alter table public.jobs add constraint jobs_status_check
  check (status in ('draft', 'pending', 'open', 'paused', 'closed', 'rejected'));
-- imported jobs keep the old three, so the importer's closing step never meets the new ones
alter table public.jobs drop constraint if exists jobs_new_statuses_employer_only;
alter table public.jobs add constraint jobs_new_statuses_employer_only
  check (source = 'employer' or status in ('pending', 'open', 'closed'));
-- an open employer listing is exactly the version an admin approved
alter table public.jobs drop constraint if exists jobs_open_means_approved;
alter table public.jobs add constraint jobs_open_means_approved
  check (source <> 'employer' or status <> 'open' or coalesce(version = approved_version, false));
-- nobody reviews their own listing
alter table public.jobs drop constraint if exists jobs_no_self_review;
alter table public.jobs add constraint jobs_no_self_review
  check (reviewed_by is null or posted_by is null or reviewed_by <> posted_by);
alter table public.jobs drop constraint if exists jobs_dates_in_order;
alter table public.jobs add constraint jobs_dates_in_order
  check (end_date is null or start_date is null or end_date >= start_date);
-- pay: max at least min, and a period exactly when there's an amount
alter table public.jobs drop constraint if exists jobs_pay_range;
alter table public.jobs add constraint jobs_pay_range check (
  (pay_min is null or pay_max is null or pay_max >= pay_min)
  and ((pay_min is null and pay_max is null) = (pay_period is null)));


-- 6. indexes: an employer's own listings (their list, the caps, deleting an account), the review
-- queue, and a job's tracker cards (taking a link off trackers)
create index if not exists jobs_by_employer on public.jobs (posted_by, created_at desc) where posted_by is not null;
create index if not exists jobs_waiting_for_review on public.jobs (submitted_at) where source = 'employer' and status = 'pending';
create index if not exists applications_by_job on public.applications (job_id) where job_id is not null;


-- 7. counting edits (decision D3). A change to ANY listing field (everything but the deadline and
-- the status) raises version, so an approval only ever covers the exact text the admin read.
-- start_date, end_date and duration_weeks count too (the lead's correction 1).
-- An admin's own edit stamps reviewed_at and reviewed_by, so it counts as approved as it's saved.
-- Owner routes never write those (they copy only listing fields)
create or replace function public.jobs_count_employer_edits()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (new.title, new.organization, new.type, new.level, new.location, new.setting, new.paid, new.pay_text,
      new.description, new.requirements, new.apply_url, new.department, new.responsibilities, new.skills,
      new.employment_type, new.start_date, new.end_date, new.pay_min, new.pay_max, new.pay_period, new.benefits,
      new.coop_term, new.duration_weeks, new.eligible_majors, new.eligible_years, new.min_age,
      new.min_experience_years, new.schedule, new.apply_instructions, new.required_documents)
     is distinct from
     (old.title, old.organization, old.type, old.level, old.location, old.setting, old.paid, old.pay_text,
      old.description, old.requirements, old.apply_url, old.department, old.responsibilities, old.skills,
      old.employment_type, old.start_date, old.end_date, old.pay_min, old.pay_max, old.pay_period, old.benefits,
      old.coop_term, old.duration_weeks, old.eligible_majors, old.eligible_years, old.min_age,
      old.min_experience_years, old.schedule, old.apply_instructions, old.required_documents) then
    new.version := old.version + 1;
    new.edited_at := now();
  else
    new.version := old.version;   -- nobody sets it by hand
  end if;
  if new.status = 'open' and new.reviewed_by is not null and new.reviewed_at is distinct from old.reviewed_at then
    new.approved_version := new.version;
  end if;
  return new;
end;
$$;
drop trigger if exists jobs_count_employer_edits on public.jobs;
create trigger jobs_count_employer_edits before update on public.jobs
  for each row when (new.source = 'employer') execute function public.jobs_count_employer_edits();


-- 8. opening an employer listing (approval, resume, reopen): the employer must be verified and the
-- approval under 90 days old. The first time it opens counts as when it was posted
create or replace function public.jobs_employer_open_rules()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.status = 'open' then
    return new;   -- it was open already
  end if;
  if not exists (select 1 from public.profiles p
                  where p.id = new.posted_by and p.role = 'employer' and p.employer_status = 'verified') then
    raise exception 'Only a verified employer''s listing can be open' using errcode = '23514';
  end if;
  if new.approved_at is null or new.approved_at < now() - interval '90 days' then
    raise exception 'This listing needs a new review before it can open' using errcode = '23514';
  end if;
  if tg_op = 'INSERT' then
    new.posted_at := now();
  elsif old.approved_at is null then
    new.posted_at := now();
  end if;
  return new;
end;
$$;
drop trigger if exists jobs_employer_open_rules on public.jobs;
create trigger jobs_employer_open_rules before insert or update of status on public.jobs
  for each row when (new.source = 'employer' and new.status = 'open')
  execute function public.jobs_employer_open_rules();


-- 9. reports from students. Only admins see who reported. A report stays if its listing is
-- deleted (title and company copied here), and goes when the reporter's account does
create table if not exists public.job_reports (
  id            uuid primary key default gen_random_uuid(),
  job_id        uuid references public.jobs(id) on delete set null,
  job_title     text not null check (char_length(job_title) <= 300),
  organization  text not null check (char_length(organization) <= 300),
  reporter_id   uuid not null references public.profiles(id) on delete cascade,
  reason        text not null check (reason in ('scam', 'asks-for-money', 'asks-for-personal-info',
                  'not-for-students', 'wrong-details', 'offensive', 'other')),
  details       text check (char_length(details) <= 1000),
  created_at    timestamptz not null default now(),
  resolved_at   timestamptz,
  resolved_by   uuid references public.profiles(id) on delete set null,
  resolution    text check (resolution in ('removed', 'no-problem')),
  unique (job_id, reporter_id),
  check ((resolved_at is null) = (resolution is null))
);
alter table public.job_reports enable row level security;
create index if not exists job_reports_open on public.job_reports (job_id) where resolved_at is null;
create index if not exists job_reports_by_reporter on public.job_reports (reporter_id, created_at desc);


-- 10. what admins did, and when. admin_id is null for things run by hand in the SQL Editor.
-- label keeps the company or listing title, so the log still reads after a delete
create table if not exists public.admin_actions (
  id           bigint generated always as identity primary key,
  admin_id     uuid references public.profiles(id) on delete set null,
  action       text not null check (action in (
                 'employer-awaiting', 'employer-verified', 'employer-rejected', 'employer-suspended',
                 'job-approved', 'job-rejected', 'job-edited', 'job-closed', 'job-deleted', 'report-resolved')),
  employer_id  uuid references public.profiles(id) on delete set null,
  job_id       uuid references public.jobs(id) on delete set null,
  report_id    uuid references public.job_reports(id) on delete set null,
  job_version  integer,
  label        text check (char_length(label) <= 300),
  note         text check (char_length(note) <= 500),
  created_at   timestamptz not null default now()
);
alter table public.admin_actions enable row level security;


-- 11. Apply presses on employer listings: a count per listing per week, nothing about who pressed
-- (decision D20: the counter itself goes live in the last milestone, with the Privacy Policy change)
create table if not exists public.job_apply_presses (
  job_id   uuid not null references public.jobs(id) on delete cascade,
  week     date not null,   -- the Monday the week starts (Boston time)
  presses  integer not null default 0 check (presses >= 0),
  primary key (job_id, week)
);
alter table public.job_apply_presses enable row level security;

create or replace function public.count_apply_press(target_job uuid)
returns void language plpgsql set search_path = '' as $$
begin
  insert into public.job_apply_presses as c (job_id, week, presses)
  select j.id, date_trunc('week', now() at time zone 'America/New_York')::date, 1
    from public.jobs j
   where j.id = target_job and j.source = 'employer' and j.status = 'open'
  on conflict (job_id, week) do update set presses = c.presses + 1;
end;
$$;


-- 12. an admin sets an employer's state. Verifying opens nothing: each listing is approved on its
-- own (review_job). Any other state takes down the listings students can reach (paused and closed
-- ones answer by link); rejected or suspended also takes down their waiting ones. Lifting it later
-- reopens nothing. Gives back how many listings were taken down
create or replace function public.set_employer_status(target_id uuid, new_status text,
  admin_note text default null, acting_admin uuid default null)
returns integer language plpgsql set search_path = '' as $$
declare
  company text;
  hidden integer := 0;
begin
  if new_status is null or new_status not in ('awaiting', 'verified', 'rejected', 'suspended') then
    raise exception 'Unknown employer status %', new_status;
  end if;
  if acting_admin = target_id then
    raise exception 'Nobody can review their own account';
  end if;
  update public.profiles
     set employer_status = new_status, employer_note = admin_note, employer_reviewed_at = now()
   where id = target_id and role = 'employer'
  returning company_name into company;
  if not found then
    raise exception 'No employer profile with id %', target_id;
  end if;

  if new_status <> 'verified' then
    with taken_down as (
      update public.jobs
         set status = 'rejected', reviewed_at = now(), reviewed_by = acting_admin,
             review_note = coalesce(admin_note, 'Hidden while ScoutSearch reviews this account')
       where posted_by = target_id and source = 'employer'
         and (status in ('open', 'paused', 'closed') or (status = 'pending' and new_status <> 'awaiting'))
      returning id
    ), unlinked as (
      -- their links come off students' trackers too (the cards stay). Matched by job_id only,
      -- never by the link itself, so an imported listing with the same link is never touched
      update public.applications a set link = null
        from taken_down t where a.job_id = t.id and a.link is not null
    )
    select count(*) into hidden from taken_down;
  end if;

  insert into public.admin_actions (admin_id, action, employer_id, label, note)
  values (acting_admin, 'employer-' || new_status, target_id, company, admin_note);
  return hidden;
end;
$$;

-- roles.sql's verify_employer used to open every waiting listing. Now it only verifies (roles.sql
-- has this same body, so running roles.sql again can't bring the old one back)
create or replace function public.verify_employer(employer_id uuid)
returns void language plpgsql set search_path = '' as $$
begin
  perform public.set_employer_status(employer_id, 'verified');
end;
$$;


-- 13. an admin approves or rejects one listing. seen_version = the version the admin read: if it
-- changed since, nothing happens (false: the route answers 409). Approve: only a waiting listing.
-- Reject (a note is required): a waiting listing, or a live, paused or closed one (a takedown).
-- Gives back true if it changed
create or replace function public.review_job(target_job uuid, decision text, seen_version integer,
  admin_note text default null, acting_admin uuid default null)
returns boolean language plpgsql set search_path = '' as $$
declare
  job record;
begin
  if decision is null or decision not in ('approve', 'reject') then
    raise exception 'Unknown decision %', decision;
  end if;
  if decision = 'reject' and coalesce(btrim(admin_note), '') = '' then
    raise exception 'Say what needs to change';
  end if;
  select id, status, version, posted_by, title into job
    from public.jobs where id = target_job and source = 'employer' for update;
  if not found then
    return false;
  end if;
  if job.version is distinct from seen_version
     or (decision = 'approve' and job.status <> 'pending')
     or (decision = 'reject' and job.status not in ('pending', 'open', 'paused', 'closed')) then
    return false;
  end if;
  if acting_admin = job.posted_by then
    raise exception 'Nobody can review their own listing';
  end if;

  if decision = 'approve' then
    -- refused with 23514 if the employer isn't verified (jobs_employer_open_rules)
    update public.jobs
       set status = 'open', approved_version = version, approved_at = now(),
           reviewed_at = now(), reviewed_by = acting_admin, review_note = null
     where id = target_job;
  else
    update public.jobs
       set status = 'rejected', reviewed_at = now(), reviewed_by = acting_admin, review_note = admin_note
     where id = target_job;
    -- if students saved it, its link comes off their trackers (the cards stay)
    update public.applications set link = null where job_id = target_job and link is not null;
  end if;

  update public.job_reports
     set resolved_at = now(), resolved_by = acting_admin,
         resolution = case when decision = 'approve' then 'no-problem' else 'removed' end
   where job_id = target_job and resolved_at is null;
  insert into public.admin_actions (admin_id, action, employer_id, job_id, job_version, label, note)
  values (acting_admin, case when decision = 'approve' then 'job-approved' else 'job-rejected' end,
          job.posted_by, target_job, job.version, job.title, admin_note);
  return true;
end;
$$;


-- 14. only our backend (the secret key) and the SQL Editor may run these.
-- Supabase lets anon and authenticated run new functions by default, through
-- <SUPABASE_URL>/rest/v1/rpc/<name>. After running this file, calling one with the publishable key
-- must answer "permission denied" (DEVELOPMENT.md has the check).
-- "public" here means everyone, not the public schema
revoke execute on function public.profiles_keep_employer_status() from public, anon, authenticated;
revoke execute on function public.jobs_count_employer_edits() from public, anon, authenticated;
revoke execute on function public.jobs_employer_open_rules() from public, anon, authenticated;
revoke execute on function public.count_apply_press(uuid) from public, anon, authenticated;
revoke execute on function public.set_employer_status(uuid, text, text, uuid) from public, anon, authenticated;
revoke execute on function public.verify_employer(uuid) from public, anon, authenticated;
revoke execute on function public.review_job(uuid, text, integer, text, uuid) from public, anon, authenticated;


-- how an admin uses these (don't run these with the rest of the file; the admin page will call them
-- through our backend later):
--
--   set an employer's state (find their id in Table Editor -> profiles). This verifies them, and opens
--   NOTHING: each listing still needs its own approval
--     select public.set_employer_status('paste-their-id-here', 'verified');
--   reject or suspend, with the reason they'll see
--     select public.set_employer_status('paste-their-id-here', 'rejected', 'We couldn''t find your organization online');

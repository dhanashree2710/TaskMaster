-- ===========================================
-- TASKMASTER - PATCH: Intern batches, bulk students,
-- Assignments & Quizzes, QR attendance
-- ===========================================
-- Run in the Supabase SQL editor AFTER foundation_schema.sql and
-- modules_schema.sql. Safe to re-run.

create extension if not exists "uuid-ossp";
create extension if not exists "pgcrypto";

-- ---------- Intern batches ----------
create table if not exists public.intern_batches (
    batch_id uuid primary key default uuid_generate_v4(),
    batch_name varchar not null,
    batch_code varchar unique,
    program varchar,
    description text,
    department_id uuid references public.departments(department_id) on delete set null,
    mentor_id uuid references public.users(user_id) on delete set null,
    start_date date,
    end_date date,
    capacity integer,
    status varchar default 'Active' check (status in ('Upcoming', 'Active', 'Completed', 'Archived')),
    created_by uuid references public.users(user_id) on delete set null,
    created_at timestamptz default now()
);

alter table public.interns add column if not exists batch_id uuid references public.intern_batches(batch_id) on delete set null;
alter table public.interns add column if not exists enrollment_no varchar;
create index if not exists idx_interns_batch on public.interns(batch_id);

-- ---------- Assignments & quizzes ----------
-- type     : 'Assignment' (file/text submission) or 'Quiz' (auto-graded MCQ)
-- audience : who can see it. 'Batch' uses batch_id.
create table if not exists public.assignments (
    assignment_id uuid primary key default uuid_generate_v4(),
    title varchar not null,
    description text,
    type varchar not null default 'Assignment' check (type in ('Assignment', 'Quiz')),
    audience varchar not null default 'Batch' check (audience in ('Batch', 'All Interns', 'All Employees', 'Everyone')),
    batch_id uuid references public.intern_batches(batch_id) on delete cascade,
    file_url text,
    file_name text,
    questions jsonb,                 -- quiz: [{q, options:[..], answer:index, marks}]
    time_limit_minutes integer,
    total_marks numeric default 0,
    due_date timestamptz,
    allow_late boolean default true,
    show_answers boolean default true,
    status varchar default 'Published' check (status in ('Draft', 'Published', 'Closed')),
    created_by uuid references public.users(user_id) on delete set null,
    created_at timestamptz default now()
);
create index if not exists idx_assignments_batch on public.assignments(batch_id);

create table if not exists public.assignment_submissions (
    submission_id uuid primary key default uuid_generate_v4(),
    assignment_id uuid not null references public.assignments(assignment_id) on delete cascade,
    user_id uuid not null references public.users(user_id) on delete cascade,
    submission_text text,
    file_url text,
    file_name text,
    answers jsonb,                   -- quiz: [selectedIndex, ...]
    score numeric,
    max_score numeric,
    status varchar default 'Submitted' check (status in ('Submitted', 'Late', 'Graded', 'Returned')),
    feedback text,
    graded_by uuid references public.users(user_id) on delete set null,
    graded_at timestamptz,
    started_at timestamptz,
    submitted_at timestamptz default now(),
    constraint assignment_submissions_unique unique (assignment_id, user_id)
);
create index if not exists idx_submissions_user on public.assignment_submissions(user_id);

-- ---------- QR attendance sessions ----------
-- A manager opens a session; the screen shows a QR that rotates its token
-- every few seconds so a photo of it cannot be shared later.
create table if not exists public.attendance_qr_sessions (
    session_id uuid primary key default uuid_generate_v4(),
    title varchar,
    mode varchar default 'auto' check (mode in ('auto', 'in', 'out')),
    audience varchar default 'Everyone' check (audience in ('Everyone', 'Employees', 'Interns', 'Batch')),
    batch_id uuid references public.intern_batches(batch_id) on delete set null,
    session_date date default current_date,
    token text,
    previous_token text,
    token_expires_at timestamptz,
    expires_at timestamptz,
    is_active boolean default true,
    scans integer default 0,
    created_by uuid references public.users(user_id) on delete set null,
    created_at timestamptz default now()
);

alter table public.attendance add column if not exists marked_via varchar default 'Manual';
alter table public.attendance add column if not exists qr_session_id uuid references public.attendance_qr_sessions(session_id) on delete set null;

-- Same access model as the rest of this app (custom users-table login).
alter table public.intern_batches disable row level security;
alter table public.assignments disable row level security;
alter table public.assignment_submissions disable row level security;
alter table public.attendance_qr_sessions disable row level security;

-- Live updates for the QR screen counter and new assignments.
do $$
begin
  begin alter publication supabase_realtime add table public.attendance; exception when others then null; end;
  begin alter publication supabase_realtime add table public.assignments; exception when others then null; end;
end $$;

-- ---------- Storage bucket for assignment / quiz / submission files ----------
insert into storage.buckets (id, name, public)
values ('assignments', 'assignments', true)
on conflict (id) do update set public = true;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'assignments public read') then
    create policy "assignments public read" on storage.objects for select using (bucket_id = 'assignments');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'assignments anon upload') then
    create policy "assignments anon upload" on storage.objects for insert with check (bucket_id = 'assignments');
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'storage' and tablename = 'objects' and policyname = 'assignments anon update') then
    create policy "assignments anon update" on storage.objects for update using (bucket_id = 'assignments');
  end if;
end $$;

notify pgrst, 'reload schema';

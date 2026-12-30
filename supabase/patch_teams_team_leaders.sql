-- ===========================================
-- TASKMASTER - PATCH: Teams (task groups) with a Team Leader
-- • teams + team_members: a named group of people with one leader
-- • tasks.team_id / tasks.team_leader_id: who leads the work on a task.
--   A team leader can follow the group's tasks, progress, hours and
--   attendance (attendance is view-only), update task status/progress,
--   approve extensions and send reminders.
-- ===========================================
-- Run in the Supabase SQL editor AFTER patch_tasks_jira_presence_push.sql.
-- Safe to re-run.

create extension if not exists "pgcrypto";

create table if not exists public.teams (
    team_id uuid primary key default gen_random_uuid(),
    team_name varchar not null,
    description text,
    team_leader_id uuid references public.users(user_id) on delete set null,
    batch_id uuid references public.intern_batches(batch_id) on delete set null,
    status varchar default 'Active',
    created_by uuid references public.users(user_id) on delete set null,
    created_at timestamptz default now()
);

do $$ begin
  alter table public.teams add constraint teams_status_check check (status in ('Active', 'Archived'));
exception when duplicate_object then null; end $$;

create table if not exists public.team_members (
    id uuid primary key default gen_random_uuid(),
    team_id uuid not null references public.teams(team_id) on delete cascade,
    user_id uuid not null references public.users(user_id) on delete cascade,
    added_at timestamptz default now(),
    unique (team_id, user_id)
);

alter table public.tasks add column if not exists team_id uuid references public.teams(team_id) on delete set null;
alter table public.tasks add column if not exists team_leader_id uuid references public.users(user_id) on delete set null;

create index if not exists idx_teams_leader on public.teams(team_leader_id);
create index if not exists idx_team_members_user on public.team_members(user_id);
create index if not exists idx_tasks_team on public.tasks(team_id);
create index if not exists idx_tasks_team_leader on public.tasks(team_leader_id);

-- Same access model as the rest of the app
alter table public.teams disable row level security;
alter table public.team_members disable row level security;

do $$ begin
  begin alter publication supabase_realtime add table public.teams; exception when others then null; end;
  begin alter publication supabase_realtime add table public.team_members; exception when others then null; end;
end $$;

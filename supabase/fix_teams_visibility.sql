-- =====================================================================
-- TaskMaster: teams not showing on the Teams page
-- Run in Supabase -> SQL editor. Safe to run more than once.
-- The app uses the anon key with RLS off (like every other TaskMaster
-- table). If Supabase switched Row Level Security ON for the new team
-- tables, the app can't read them and the Teams page stays empty.
-- =====================================================================

-- 1) Make sure the tables and columns exist (same as patch_teams_team_leaders.sql)
create table if not exists public.teams (
  team_id uuid primary key default gen_random_uuid(),
  team_name varchar(150) not null,
  description text,
  team_leader_id uuid references public.users(user_id) on delete set null,
  batch_id uuid references public.intern_batches(batch_id) on delete set null,
  status varchar(20) default 'Active',
  created_by uuid references public.users(user_id) on delete set null,
  created_at timestamptz default now()
);
create table if not exists public.team_members (
  id uuid primary key default gen_random_uuid(),
  team_id uuid not null references public.teams(team_id) on delete cascade,
  user_id uuid not null references public.users(user_id) on delete cascade,
  added_at timestamptz default now(),
  unique (team_id, user_id)
);
alter table public.tasks add column if not exists team_id uuid references public.teams(team_id) on delete set null;
alter table public.tasks add column if not exists team_leader_id uuid references public.users(user_id) on delete set null;

-- 2) Let the app read and write them
alter table public.teams disable row level security;
alter table public.team_members disable row level security;
grant select, insert, update, delete on public.teams to anon, authenticated;
grant select, insert, update, delete on public.team_members to anon, authenticated;

-- 3) Teams with an empty status count as Active
update public.teams set status = 'Active' where status is null or trim(status) = '';

-- 4) Live updates
do $$ begin
  begin alter publication supabase_realtime add table public.teams; exception when others then null; end;
  begin alter publication supabase_realtime add table public.team_members; exception when others then null; end;
end $$;

-- 5) Check: you should see your teams here
select t.team_name, t.status, u.user_name as leader,
       (select count(*) from public.team_members m where m.team_id = t.team_id) as members,
       (select count(*) from public.tasks k where k.team_id = t.team_id) as tasks
from public.teams t
left join public.users u on u.user_id = t.team_leader_id
order by t.created_at desc;

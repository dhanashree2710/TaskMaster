-- ===========================================
-- One-time clean-up: students (role Intern) are only Present or Absent.
-- Turns their old "Late" and "Half Day" attendance rows into "Present".
-- Employees' Late / Half Day records are not touched.
-- Run once in the Supabase SQL editor. Safe to re-run.
-- ===========================================
update public.attendance a
set status = 'Present',
    remarks = coalesce(nullif(a.remarks, '') || ' · ', '') || 'was ' || a.status
from public.users u
where u.user_id = a.user_id
  and u.role = 'Intern'
  and a.status in ('Late', 'Half Day');

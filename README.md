# TaskMaster

TaskMaster is a static HTML/CSS/JS workspace for tasks, people, attendance, reports, and team operations. It uses Bootstrap for layout helpers, custom responsive styling, and Supabase only as the database.

## Current Auth Model

Supabase Auth has been removed from the app flow. Login and registration use only the `public.users` table.

- `index.html` signs in by checking `user_email`, `user_password`, and `status` in `public.users`.
- Successful login stores the current user in `localStorage`.
- `register.html` is no longer linked from the login page.
- Only logged-in `Super Admin`, `Admin`, and `Manager` users can access `register.html`.
- `forgot-password.html` is now an access-help page that checks whether an email exists.
- `reset-password.html` explains that password changes are managed by admins/managers.

## What's new in v4 — Teams & team leaders

**Setup:** run `supabase/patch_teams_team_leaders.sql` once in the Supabase SQL editor (after the v3 Jira patch).

- **Teams** page (menu → Work → Teams): managers, admins and batch mentors create a team with a name, a **team leader** and members (pick people, or add a whole batch at once).
- **Give a task to a team:** Tasks → New task → Assign to → **Team**. Everyone in the team gets their own copy; the team's leader is filled in automatically.
- **Any task can have a team leader:** in New task, pick "Team leader (optional)" — useful for a task given to several people without making a team ("task group").
- **Excel task upload with names:** the template (Tasks → Import, or Teams → Upload tasks & teams) is a real Excel file with a **People** sheet (name, email, roll no, batch) and a **Teams** sheet to copy from. Columns: Title, Description, **Assign To** (names / roll numbers / emails, several separated by `;`), Batch Code, **Team**, **Team Leader**, Type, Priority, Start Date, Due Date, Estimated Hours, Checklist.
  - Team = an existing team → everyone in it gets the task and its leader leads it.
  - Team = a new name → that team is created from the Assign To people, with the Team Leader given on the row.
  - Same name for two people → use roll number or email (the review screen tells you).
- **Upload tasks for one team:** open a team → **Upload tasks**. Leave Assign To empty for the whole team, or write names for some members.
- **Upload a member list when creating a team:** New team → **Upload member list** (Excel/CSV, one person per row: Name, Roll No or Email; put "Yes" in a Team Leader column to set the leader). Sample: `samples/team-members-template.csv`.
- **What the team leader can do:** see all of the team's tasks on the Tasks page and on the team page (progress, hours logged, on-time rate, timeline, member ranking), assign new tasks to the team, update status/progress, approve extension requests, and get notified when members change status or finish.
- **What the team leader can't do:** delete tasks, change who a task is assigned to, or edit the team itself.
- **Attendance is view-only for leaders:** the team page shows who's in today and a monthly register (P/L/HD/A/H; students only P/A) with CSV export. Corrections are still made by admins on the Attendance page.
- The Teams page appears for managers, admins, mentors and anyone who leads a team or a task group. Ordinary members don't see it.

## What's new in v3 — Jira-style work tracking

Run **`supabase/patch_tasks_jira_presence_push.sql`** once in the Supabase SQL editor (after `patch_batches_assignments_qr.sql`). Safe to re-run. Until you run it the app keeps working, but tasks won't store their batch, type or timings.

- **Assign tasks to a batch or to people.** New task → **Batch** → choose the batch. Every student is ticked, so untick anyone to leave them out, or use **People** to pick anyone by name. Each person gets their own copy with its own progress. The copies are linked, so the batch report can show results like "7/12 done".
- **Jira-style tasks.** Each task has:
  - a key (TM-123), a type (Task, Story, Bug, Learning, Research, Review), a priority and a **start → due period** with an estimate in hours
  - a **work log** where people log hours, and time tracking that compares logged hours to the estimate
  - a checklist that moves the progress bar, **comments** (the other person is notified), and a **history** of every change
  - an "on time / late" result when it's done, plus extension requests
- **Views:** Board, List and **Timeline** (a Gantt chart of each person's allocation period with a "today" line).
- **Import tasks from Excel/CSV.** Tasks → **Import from Excel** (or batch page → Tasks & Progress → Import tasks). Template: `samples/tasks-import-template.csv`, also downloadable in the app. Columns: Title, Description, Assign To Email, Batch Code, Type, Priority, Start Date, Due Date, Estimated Hours, Checklist (items separated by `;`).
  - A row with an email goes to that person. A row with a batch code and no email goes to every student in that batch.
  - Rows are checked and previewed before anything is created, and each person gets one notification listing their new tasks.
- **Batch progress report.** Batch page → **Tasks & Progress**:
  - the tasks given to the batch, with how many students are done, average progress, on-time rate and hours
  - each member's progress and score
  - the allocation timeline, a CSV export, and "Remind students who haven't finished"
- **Performance page** (managers/admins): ranks everyone by a score from on-time delivery (40%), completion (20%), task progress (15%), attendance (15%) and daily reports (10%).
  - Shows the top three, who logged the most hours and who is most overdue.
  - Filter by period, role or batch, export to CSV, and click a person for their full report and timeline.
- **Admin Panel → Active today.** For each person:
  - whether they are online now (seen in the last 5 minutes), active today or not active
  - their check-in/out time, last seen time, hours logged and daily report
  - "Remind not-active" sends a reminder to everyone who hasn't been active
  - The open app updates `users.last_seen_at` every 2 minutes.
- **Profile:** Settings → Profile now edits **email** (your login; it checks for duplicates) and **mobile number** (stored on `users.phone` and on the employee/intern record).
- **Notifications:**
  - Phone/desktop alerts now go through the service worker, so they work on Android Chrome (the old `new Notification()` call is blocked there).
  - The app plays a sound, shows the unread count on the bell and the app icon, and reminds you daily of tasks due today, due tomorrow or overdue.
  - You're notified about comments, status changes, completion (on time or late) and extensions.
  - Settings → Notifications has a **Send a test** button.

### Phone notifications when the app is closed (Web Push) — optional, one-time setup
Without this step, people get alerts while TaskMaster is open, including when it's in the background. With it, alerts arrive even when the app is closed, like WhatsApp.
1. Install the Supabase CLI and log in: `npm i -g supabase && supabase login && supabase link --project-ref <your-ref>`
2. Make keys: `npx web-push generate-vapid-keys`
3. Store them as secrets: `supabase secrets set VAPID_PUBLIC_KEY=<public> VAPID_PRIVATE_KEY=<private> VAPID_SUBJECT=mailto:you@yourdomain.com`
4. Deploy the function: `supabase functions deploy send-push --no-verify-jwt`
5. In the Supabase dashboard go to **Database → Webhooks → Create**. Choose table `notifications`, event `INSERT`, type **Supabase Edge Functions**, function `send-push`.
6. Paste the **public** key into `WEB_PUSH_PUBLIC_KEY` at the top of `assets/js/notifications.js`, then deploy.
7. Each person opens the app once and allows notifications. On iPhone, they must first add the app to the Home Screen (iOS 16.4+).
Never put the private key in the website files.

## What's new in v2

- **Redesigned UI**: new colours and type, grouped sidebar (Work / Learning / People / Connect / System), a role-aware home screen, mobile bottom tab bar with a centre **Scan** button, bottom-sheet dialogs on phones, light and dark themes.
- **Download the app (PWA)**: `manifest.json` + `sw.js` make TaskMaster installable on Android, iPhone and desktop. "Install app" / "Get the app" buttons appear on the login page, top bar and sidebar, with step-by-step instructions for each device. `offline.html` shows when there's no connection.
- **Intern batches**: Interns → **Batches** tab. Create batches (code, program, dates, mentor, capacity), see members, add/remove interns, export the list, and start an assignment for a batch.
- **Bulk student import**: Interns → **Bulk import**. Upload Excel/CSV (template provided). Each new student gets a `users` login (role Intern) and an `interns` profile in the chosen batch. Rows are checked first (bad emails, duplicates, already registered). After the import you can download a CSV of login emails and passwords.
- **Assignments & quizzes**: new **Assignments** page for everyone. Managers attach a file to an assignment, or upload an Excel/CSV of questions to create an auto-graded quiz with an optional time limit. Students and employees see only what's meant for them. They download the file and submit text plus a file, or take the quiz and see their score straight away. Managers see who has and hasn't submitted, grade work, send reminders and export results.
- **QR attendance**: Attendance → **Show attendance QR** (managers). The code changes every 20 seconds and shows a live list of who has scanned. Students and employees tap **Scan QR** (or the centre tab on a phone), scan with the in-app camera, scan with the normal phone camera (the QR is a link, and it still works if they need to log in first), or type the 6-digit code. Settings: check-in / check-out / auto, who can scan (everyone, employees, interns or one batch), and how long the session stays open.

## Included Pages

- `index.html` - private workspace sign in.
- `dashboard.html` - full app: Dashboard, Tasks, Employees, Interns, Attendance, Leave, Reports, Wall, Chat, Meetings, Admin Panel, and Settings, all in one role-aware single-page shell.
- `register.html` - protected managed user registration (also creates the matching `employees`/`interns` row).
- `forgot-password.html` - account access help.
- `reset-password.html` - stale reset-link fallback.

## Modules

Every module below reads and writes Supabase directly and includes filters:

- **Tasks** - kanban/list views, assign to teammates, checklists, progress, extension requests/approvals. Filters: status, priority, assignee, search.
- **Employees / Interns** - directories linked to `public.users` (created automatically by Register User), department & mentor linking, profile editing. Filters: search, department/status.
- **Attendance** - check-in/check-out, working hours, team view for managers with **Employees / Interns / Everyone tabs** (driven by `users.role`). Filters: date range, status, person.
- **Leave** - apply for leave, manager approve/reject. Filters: status, type, person.
- **Reports** - daily work logs with manager remarks. Filters: date, person.
- **Wall** - company feed with likes and comments.
- **Chat** - rooms with membership, realtime messages.
- **Meetings** - schedule with invitees, upcoming/past filter.
- **Admin Panel** (Super Admin/Admin only) - manage user roles/status, departments, holidays, and an activity audit log.
- **Settings** - profile, password, and notification preferences.

## Notifications

Every module writes rows into `public.notifications` when something relevant happens (task assigned, leave decided, meeting invite, chat message, etc.). The bell icon in the top bar shows a live, realtime unread count via Supabase Realtime.

For phone alerts, the app also requests the browser's Notification permission and fires a native notification when a new row arrives while the tab (or installed home-screen app) is open. `manifest.json` lets people "Add to Home Screen" on iOS/Android for a more native feel. True push notifications that wake the app when it's fully closed require a backend push service (e.g. web push + a server), which is outside this static-site setup.

## Registration & Roles

Only **Super Admin**, **Admin**, and **Manager** accounts can register new users (`register.html`). Registering an Employee or Intern always creates two linked rows: one in `public.users` (login/role) and one in `public.employees` or `public.interns` (profile, tied back via `user_id`) - matching every field in your `employees`/`interns` table definitions, including bank/ID details, department, manager/mentor linking, etc. The `users.role` check constraint only allows `Super Admin`, `Admin`, `Manager`, `Employee`, `Intern` - the app's role dropdowns match this exactly.

## Biometric Login

Settings → Security lets a signed-in user enable fingerprint/Face ID sign-in for the current device using the browser's WebAuthn platform authenticator. The credential id is stored in `user_biometric_credentials` (linked to `users.user_id`) and also cached in that browser's local storage. The next time they visit `index.html` on the same device, a "Sign in with biometrics" button appears; tapping it triggers the real OS biometric prompt and, on success, signs them in as that user.

Because this is a static site with no backend, the signed WebAuthn assertion isn't cryptographically verified server-side - a successful OS biometric prompt plus a matching stored credential id is treated as proof of presence. For a production deployment, verify the assertion signature on a server before trusting it.

## Database Setup

**Upgrading an existing project?** Run `supabase/patch_batches_assignments_qr.sql` once in the Supabase SQL editor. It adds `intern_batches`, `assignments`, `assignment_submissions`, `attendance_qr_sessions`, new columns on `interns` (`batch_id`, `enrollment_no`) and `attendance` (`marked_via`, `qr_session_id`), and a public `assignments` storage bucket. It is safe to run more than once. Until it is run, the rest of the app keeps working and the new pages show a "not set up yet" message.

For a new project, run these files in the Supabase SQL editor, in order (then the patch above):

1. `supabase/foundation_schema.sql` - users, employees, interns, tasks, attendance, leave, reports, posts, meetings, chat, and a starter Super Admin account.
2. `supabase/modules_schema.sql` - adds `notifications`, `comments`, `task_files`/`task_checklists`, `chat_members`, `meeting_attendees`, `holidays`, `activity_logs`, and `user_biometric_credentials`, and turns on Realtime for `notifications`, `messages`, and `tasks`.

Change the starter admin email/password in `foundation_schema.sql` before running it:

```sql
insert into public.users (user_name, user_email, user_password, role, status)
values ('Super Admin', 'admin@taskmaster.local', 'admin123', 'Super Admin', 'Active')
on conflict (user_email) do nothing;
```

## Supabase Client

Update `assets/js/supabase-client.js` with your project URL and anon key:

```js
const SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
const SUPABASE_ANON_KEY = 'YOUR-SUPABASE-ANON-KEY';
```

## Hosting notes (important for the app & QR scanning)

- Host on **HTTPS** (Netlify, Vercel, GitHub Pages, Cloudflare Pages…). Phones only allow the camera and "Install app" on HTTPS (or `localhost`).
- The QR link points to wherever the manager opened the app, so open the QR screen from the real hosted address, not a local file.
- Libraries for Excel reading (SheetJS), QR drawing (qrcodejs) and QR scanning (html5-qrcode) load from CDNs only when a feature needs them.
- Security caveat: like the rest of this app, everything runs in the browser with the anon key and RLS disabled. Quiz answer keys are sent to the student's browser, and QR tokens are checked by the client. That is fine for a trusted internal tool. For high-stakes exams, grade and validate in a Supabase Edge Function instead.

## Run Locally

Open `index.html` directly or serve the folder with any static server.

```bash
python -m http.server 5500
```

Then open `http://localhost:5500`.

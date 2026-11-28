# 05 — Development roadmap

Eight stages, as specified in the brief. Each stage ends with:

1. a report: what was built, files changed, what works, known issues;
2. tests run, with results;
3. step-by-step instructions to try it yourself.

A feature is "done" only when it is backed by the database, survives an app
restart and a sync, has loading, empty and error states, and has tests.
Placeholders are never reported as features.

## Stage 1 — Product & architecture ✅ (this stage)

- [x] Inspect existing repositories (none is ASCEND; this is a new project)
- [x] Product definition, information architecture, product decisions — `01-product.md`
- [x] Architecture, sync design, security model, AI design — `02-architecture.md`
- [x] Database schema (target, staged) — `03-database.md`
- [x] Scheduling engine specification — `04-scheduler.md`
- [x] Roadmap and risks — this file and `06-risks.md`
- [x] Validated on real Postgres 16: RLS isolation, owner spoofing rejected,
      cross-user foreign-key links rejected, `ON DELETE SET NULL (col)` behaviour.

## Stage 2 — Foundation

Split in two so each half can be verified on its own.

**2a. App shell & design system**
- npm-workspaces monorepo: `apps/mobile` (Expo SDK 58, TypeScript strict) and `packages/domain`
- ESLint (with layering rules), Prettier, `tsconfig` paths, Jest (`jest-expo`)
- Design tokens: colour (dark: background `#101318`, surface `#1C2430`, accent
  `#739BEA`, text `#E9EDF3`, muted slate; light: off-white, dark text,
  restrained blue, subtle borders), spacing scale (4-pt), radii (8/12/16),
  type scale (Inter), elevation by border rather than shadow, motion durations
- Theme provider (system, light or dark; persisted), status bar, safe areas
- Primitives: Text, Button, IconButton, TextField, TextArea, Select sheet,
  Date/Time picker, SegmentedControl, Chip, Checkbox, Switch, Card, ListRow,
  SectionHeader, ProgressBar, EmptyState, ErrorState, Skeleton, Toast,
  ConfirmDialog, BottomSheet, Badge, Divider
- A **design catalogue screen** (dev menu) rendering every component in both
  themes. I'll screenshot it for your review.
- Expo Router: auth stack plus the five tabs (Home, Goals, Planner, Insights,
  Profile), each with its real header (capture and AI entry points wired to
  sheets that say plainly what arrives in later stages, without fake buttons),
  and the Planner segment bar
- Supabase client with encrypted session storage; sign up, email verification,
  sign in, sign out, password reset by 6-digit code, session restore; form
  validation and error messages

**2b. Data layer**
- Supabase project config, first migrations: `profiles`, `user_preferences`,
  `availability_windows`, `categories`, triggers (`set_updated_at`,
  `forbid_user_id_change`, `handle_new_user` with default categories)
- `sync_push` / `sync_pull` functions with the conflict rules
- SQL test harness: the "every table has RLS" guard, cross-user isolation
  tests, ownership foreign-key tests, sync RPC tests
- Local SQLite with Drizzle, migrations, the repository pattern, live queries
- Sync engine: outbox, push/pull, backoff, idempotency, conflict log, sync
  status indicator, offline banner
- Schema-parity test (Postgres ↔ Drizzle)
- Settings: theme, profile, timezone, day bounds and preferred hours (the first
  real, synced preferences)
- CI (GitHub Actions): typecheck, lint, unit tests, SQL tests, `expo export`
  for iOS and Android

**You test:** create a Supabase project and push the migrations (exact
commands provided). Then:
1. Run the app in Expo Go and create an account.
2. Change the theme and preferences.
3. Turn on airplane mode, change a setting, and reconnect.
4. Sign in on a second device and see it there.

## Stage 3 — Core: goals, tasks, habits, planner, scheduler, Home

- **Goals.** Create, edit, archive, delete (soft, restorable); categories;
  priority list with drag-to-reorder; milestones; action checklist; notes;
  resource links (clickable, organised); progress modes and progress history.
- **Tasks.** Full CRUD; states (inbox → planned → in progress → completed /
  cancelled / archived); subtasks; goal and milestone links; recurrence; task
  history; smart lists (Inbox, Today, Upcoming, By goal, Completed).
- **Habits.** Custom habits; all frequency kinds; preferred days and times;
  pause and archive; check-off creates `habit_logs`; consistency stats; history
  calendar; notes.
- **Calendar.** Day, week and month views; events; recurring events; locked
  commitments; deadlines overlay; free-time display; drag-and-drop rescheduling
  in day and week views.
- **Scheduler engine.** Full spec in `04-scheduler.md`, with the property-based
  test suite.
- **Home.** Greeting and date; Today strip; Now & Next; today's schedule (move,
  lock, resize, complete, start focus); priorities; habits due; deadlines;
  upcoming events; missed-work flow.
- **Quick capture.** All seven item types; deterministic natural-language
  parser; offline.
- **Local notifications v1.** Habit and task reminders, standalone reminders,
  quiet hours, daily cap.

Acceptance criteria covered: **1–11**.

## Stage 4 — Personal development

- Focus timer: start, pause, resume, stop; linked task or goal; optional
  breaks; survives app kill; history.
- Study sessions (timer or manual) linked to tasks and goals.
- Study timelapse upload (validation, progress, retry, playback, delete,
  history) and revocable share links.
- Projects and Missions: stages, milestones, tasks, notes, completion summary.
- Workout tracker: custom exercises, plans, sessions, sets, personal records.
- Athletic development: sports, training sessions, skill ratings.
- Training planner (feeds the scheduler).
- Social planner: people, birthdays, plans, reminders.
- Experiences list.
- Knowledge Vault (search, categories, tags), Workspace notes, Daily Journal,
  Decision Journal, Reading & Learning, Idea Incubator, Sleep & Recovery.

Acceptance criteria covered: **12, 13, 14, 16**.

## Stage 5 — Insights & advanced systems

- Insights Overview.
- **Weekly reports.** Shared deterministic `computeWeeklyStats`: tasks
  completed, missed and postponed; habit consistency; study time; goal and
  project progress; time allocation; achievements; attention areas; and a
  deterministic next-week plan. Generated automatically, with history and
  comparison.
- Sunday Reset flow.
- Achievements (automatic plus manual) and the Life Timeline.
- Life Balance Map.
- Time Reality (planned vs actual).
- Monthly challenges.
- Skill Trees.
- Life Graph Connections.
- Purge job for tombstones.
- Carried over from Stage 4: revocable timelapse share links, birthday notifications, read-only
  device calendar import.

Acceptance criterion covered: **15**.

## Stage 6 — ASCEND AI

- Edge Functions (Anthropic SDK, server-side key), per-user quotas, AI access
  settings per data area.
- Context tools under RLS; proposal schema; deterministic risk classification;
  approval UI (Accept / Edit / Reject per action).
- Life Command assistant (streaming).
- Daily briefing.
- Goal strategist (ambition → plan proposal).
- "What should I do now?" (deterministic pick plus AI explanation).
- Weekly AI review narrative.
- Life Audit.
- Predictive-planning explanations.
- Personal Memory (review, delete, AI-suggested memories pending approval).
- Opportunity Engine (no invented listings; web search with citations).
- Voice capture (introduces the development build).

Acceptance criteria covered: **17, 18**.

## Stage 7 — Testing & refinement

- Maestro end-to-end suite on iOS and Android.
- Multi-device sync and conflict scenarios.
- Offline matrix.
- RLS penetration tests with two real users through the REST API.
- Performance with a large dataset: 5k tasks, 2 years of habit logs, cold
  start, list virtualisation.
- Accessibility: VoiceOver and TalkBack labels, dynamic type, contrast, touch
  targets.
- Design consistency pass.
- Fix everything found, rather than only reporting it.

Acceptance criteria covered: **19–22**.

## Stage 8 — Release preparation

- EAS build profiles (development, preview, production).
- App icon and splash (light and dark).
- Sign in with Apple and Google.
- Environment configuration for staging and production Supabase.
- Privacy policy and in-app privacy screen.
- App Store privacy labels and Play data-safety form.
- Crash reporting (opt-in, PII-scrubbed — to be decided).
- Store metadata.
- Deployment runbook and testing instructions.
- Release only after a full device pass.

## Acceptance criteria → stage

| # | Criterion | Stage |
|---|---|---|
| 1 | Create and edit own goals | 3 |
| 2 | Organise goals by priority | 3 |
| 3 | Goal notes, milestones, video links | 3 |
| 4 | Custom habits | 3 |
| 5 | Custom habit schedules and frequencies | 3 |
| 6 | Habit completion saved and tracked | 3 |
| 7 | Tasks linked to goals | 3 |
| 8 | Scheduler uses real tasks, habits and commitments | 3 |
| 9 | Scheduler respects locked events | 3 |
| 10 | Manual schedule override | 3 |
| 11 | Sensible rescheduling of unfinished tasks | 3 |
| 12 | Timelapse upload and retrieval | 4 |
| 13 | Study sessions linked to tasks and goals | 4 |
| 14 | Focus timer records sessions | 4 |
| 15 | Weekly reports from real activity | 5 |
| 16 | Projects and milestones | 4 |
| 17 | AI retrieves approved context | 6 |
| 18 | AI approval for significant changes | 6 |
| 19 | Data syncs correctly | 2 (engine) · 7 (verified at scale) |
| 20 | No cross-user access | 2 onwards (every migration) · 7 (penetration tests) |
| 21 | Works on iOS and Android | every stage (Expo Go) · 7–8 (builds) |
| 22 | Consistent design | 2 (system) · 7 (pass) |

## Implementation log

### Stages 2–3 (built)

Delivered: monorepo; design system (`apps/mobile/src/ui`); Expo Router with the five tabs; email
sign-up with code verification, sign-in, code-based password reset and encrypted session storage;
migrations for identity, preferences, categories and all Stage 3 tables with RLS; the sync API; the
on-device store with outbox and sync engine; Home, Goals (priority drag-and-drop, milestones,
checklist, notes, links, progress), Habits (all frequencies, logs, history calendar, consistency),
Tasks (states, subtasks, recurrence, history, smart lists, split), Calendar (day grid with drag-to-move,
week, month, recurring events, locked commitments), the scheduler with missed-work flow, quick capture,
a real-data Insights overview, and settings (theme, scheduling, preferred hours, categories, sync,
export, account deletion).

Deviations from the Stage 1 plan, and why:

- **Drizzle was not used.** The local schema and codecs are generated from the shared table registry
  (`packages/domain/src/schema.ts`), which a test checks against Postgres. One source of truth, no
  second schema to keep in step, and the whole data layer runs under Node for testing.
- **No bottom-sheet library.** Pickers and editors use a small `Sheet` on the native `Modal`; quick
  capture uses the native form-sheet presentation.
- **No `rrule`/`date-fns-tz`.** Recurrence (RFC 5545 subset) and timezone maths are small, fully tested
  modules in `packages/domain`.
- **Domain tests run on Node's built-in test runner** (TypeScript type-stripping and `node:sqlite`),
  so the scheduler, data layer and repositories are tested without a simulator.
- **Future days are previewed, not saved.** Only today's plan is persisted; viewing tomorrow shows what
  the scheduler would do, so a task is never double-booked across days.

Known limitations (to address in later stages):

- Not yet run on a physical device or simulator.
- Notifications (habit/task reminders) are stored but not yet scheduled on the device — Stage 4 adds
  local notifications together with the focus timer.
- The `delete-account` Edge Function is written but was not executed in this environment (no Deno or
  Supabase stack available); test it against your project before relying on it.
- Device calendar import (read-only) is planned with Stage 4.

### Stage 4 (built)

Delivered:

- **Focus** (`features/focus`): timer with pause/resume that survives the app being closed (state in the
  device database), four session types, links to a task, goal, project, learning item or plan block,
  manual logging, history, and totals. Recorded focus counts towards a task's estimate in the scheduler,
  and finishing a session started from a plan block completes that block. Sessions under a minute are
  not recorded.
- **Study timelapses** (`features/focus/videos.ts`, `videoStorage.ts`, `VideoScreens.tsx`): MP4/MOV
  validation (type and size), private bucket `study-videos` with per-user folder policies, upload through
  a short-lived signed URL as a background transfer with progress, cancel and retry, playback through
  one-hour signed URLs, and deletion of both file and record.
- **Projects and missions** (`features/projects`): stages, project milestones, tasks, notes, focus time,
  status, and a completion summary. A mission requires an objective and a deadline.
- **Training** (`features/training`): exercises (with a starter set), workout templates, live workout
  logging with personal-record detection (heaviest, estimated one-rep max, reps), sports, training
  sessions linked to skills, and skill levels with history.
- **Social** (`features/social`): social plans from the calendar, birthdays from People, experiences.
- **Collections** (`features/collections`): Daily Journal (one entry per day), Decision Journal (with
  review dates), Reading & Learning (progress), Knowledge Vault, Idea Incubator, Workspace notes, People,
  Experiences and Sleep & Recovery (14-day summary), all from one definition-driven list/editor with search
  and filters.
- **Local notifications** (`features/notifications`): a pure planner chooses what to schedule for the next
  seven days — habit reminder times on due days (not once done), reminders you set, the focus timer's end,
  and optional nudges before planned blocks — respecting quiet hours and a daily cap (reminders you set
  always arrive). The device schedule is replaced whenever the plan changes; tapping a notification opens
  the right screen. Off until the user turns it on.
- **Database** (`supabase/migrations/20261122000003_personal_development.sql`): 25 new tables, all with
  RLS and ownership-enforcing foreign keys, plus the storage bucket and policies; `supabase/tests/stage4.test.ts`
  checks isolation on every new table, storage privacy, skill-tree cycles, and that uniqueness errors never
  reveal another user's data.

Deviations from the plan, and why:

- **Training reaches the scheduler through habits and training events**, not through workout templates.
  A flexible routine ("Gym, Mon/Wed/Fri, 60 min") is a habit the scheduler already places; a fixed session
  is a recurring *training* event it plans around. Workout templates are what you start a workout from.
- **Timelapse share links are not built yet.** Videos are private to their owner, which meets "never
  publish or share automatically"; user-controlled, revocable sharing is planned with Stage 5's reports.
- **Birthday reminders are shown, not notified.** Upcoming birthdays appear in Planner → Social; they will
  join the notification planner with the Stage 5 weekly reset.

Known limitations:

- Still not run on a physical device or simulator; notifications, video picking/upload and playback need a
  device to verify.
- Supabase's Free plan caps a single upload at 50 MB (Pro: configurable).
- Device calendar import (read-only) is not done yet; moved to Stage 5.

### After Stage 4: goal markers and blocked time (requested)

- **Milestones when creating a goal.** The new-goal form takes any number of milestones with optional
  dates; the goal and its milestones are saved together or not at all, and a milestone may not fall after
  the goal's deadline.
- **Goal roadmap.** `goalRoadmap` (`packages/domain/src/progress.ts`) lays milestones out on a line from the
  goal's start to its deadline with today marked, the next milestone due, and overdue ones counted; shown on
  the goal screen.
- **Named blocked time.** Availability windows gained a `label`
  (`supabase/migrations/20261128000004_named_time_windows.sql`). *Blocked time* (school, a morning routine,
  a commute) has one-tap presets, can be edited per group of days, is never planned over (the scheduler
  already treated it as an obstacle; `features/settings/blocked.test.ts` checks this end to end), and is shown
  on Home and in the Planner day view.

### Plan my week (requested: "simpler — habits, this week's goals, straight into my planner")

- **One screen** (`features/week/PlanWeekScreen.tsx`, Home → *Plan my week*): habits with three choices
  (name, how often, how long; one-tap ideas), this or next week's goals (what, how much time, optional
  finish-by day), busy times, and the resulting week. Everything is saved as ordinary habits, tasks and
  blocked time, so the rest of the app works with it unchanged.
- **Weekly goals spread out.** Tasks can be `spread_until_due` (`supabase/migrations/20261128000005_weekly_goals.sql`):
  the scheduler gives them an even share of the remaining time each day (sessions of at least 30 minutes)
  instead of front-loading them, and plans whatever is left on the due date.
- **Week preview without double-booking.** `planDays` / `applyCarry` / `advanceCarry` in the scheduler plan
  consecutive days, each seeing what earlier days took; habits with weekly targets spread out too. The
  Planner's week view and the plan screen show this; only today's plan is saved.


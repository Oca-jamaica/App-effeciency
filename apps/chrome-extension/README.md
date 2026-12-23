# Planner — Intelligent Weekly Planner (Chrome extension)

You put in what needs doing; Planner works out when to do it. It lives in Chrome's side panel, beside
whatever page you're on, and never sends you to a website. No account: everything stays in your browser.

## What you can put in

- **Tasks** — how long, how important, an optional deadline, and (if you want) the **day** to do it on,
  or a day **and a time**.
- **Homework** — subject, how long, when it's due; it's planned before then.
- **Goals** — either **time every week** ("Learn Spanish, 2h a week, Mon/Wed/Fri") or **a total before a
  date** — for a **test**: "Maths test on 4 Jan, 4h of revision". The time is slotted in wherever your
  calendar has room, on the days you allow. Add **milestones** (past papers, chapter tests…) with dates.
- **Habits** — on set days (piano, weekdays) or a number of times a week (gym, 3×), at a preferred time
  of day or a set time. Each has a progress view: this week, streak, last 30 days, a four-week grid and
  the history of your notes.
- **Fixed commitments** — weekly (school, clubs) or one-off (dentist). Typing "Dentist thu 4pm" adds one.
- **Holidays** — date ranges where school-type commitments switch off and weekend hours apply, so the
  days are free. (Each weekly commitment can be set to carry on in holidays, like football training.)
- **To watch** — videos you want to watch, with an optional slot in a free evening. Right-click a video
  page → **Add this page to To watch**.
- **Preferences** — working hours (weekdays, and weekends/holidays), best focus time, the most task time
  in a day, sitting length and breaks, gaps around commitments, free time to protect, rest days.

## Using it

Tabs: **Today · Planned · Tasks · Homework · Goals · Habits · To watch**.

- **Add anything** in the box at the top and press Enter. It understands
  `Essay 2h !high by fri` (deadline), `Revise 45m on wed` (a set day), `Worksheet 30m #maths` (homework),
  `Dentist thu 4pm` (appointment) and pasted video links. Chips let you pick the type, length, priority,
  day and deadline instead.
- **Today**: what's now or next, anything missed (and what's happening to it), and today's timeline.
- **Planned**: the week as a strip of days (how full each is, tests flagged); tap a day for its timeline,
  plus what's coming up (tests, milestones, deadlines).
- **Done, with notes**: tick something off, then **Add a note** — how long you really spent and what you
  did ("Bench 60kg 3×8", "worked on first touch", "past paper Q1–6"). Notes show in each habit's and
  goal's history and in your monthly audit. You can also **log time** you spent outside the plan.
- **Missed something?** Tasks, homework and goal time are re-planned at the next free slot automatically.
  A missed set-day habit (like piano) can be **made up**; a times-a-week habit just happens another day.
  **Not today** pushes something to tomorrow; **Move to…** puts a task on any day (and time).
- **Monthly audit** (chart icon, and a reminder at the end of each month): time logged and where it went,
  habits kept, goal time, homework done on time, what was missed, your notes — and three questions to
  reflect on (what went well, what to change, a focus for next month), saved month by month.
- **Full timetable** (expand icon): the whole week as a calendar grid, still inside the extension.
- **Settings** (gear): commitments, holidays, preferences; save the week as a calendar (.ics) file; erase.

## Install it

1. Download **planner-extension.zip** and unzip it.
2. In Chrome, open `chrome://extensions` and turn on **Developer mode**.
3. If an older version is installed, click **Reload** on it, or remove it and continue. Your data is kept
   and upgraded either way, as long as you don't remove it.
4. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json`).
5. Pin it: puzzle-piece icon → pin **Planner**. Click it (or press **Alt+Shift+P**) to open the side panel.

## How it plans

It uses the same scheduler as the ASCEND app (`packages/domain`): commitments (with a gap either side) and
time outside your hours are never used; habits go on their days at their preferred time; tasks and homework
are placed by deadline and priority in your best focus time, split into sittings with breaks, within your
daily limit; goals share their time across the allowed days left; videos take free evening time. Today's
plan stays put as the day goes on; later days update whenever anything changes.

Permissions: `storage` (saving in this browser), `sidePanel`, `contextMenus` (right-click options) and
`activeTab` (to read a page's title when you add it to To watch). It can't read the pages you visit otherwise.

## Build it yourself

```bash
npm ci
```
```bash
npm run build --workspace @ascend/chrome-extension
```

Makes `apps/chrome-extension/dist/` and `apps/chrome-extension/planner-extension.zip`.
Tests: `npm test --workspace @ascend/chrome-extension`.

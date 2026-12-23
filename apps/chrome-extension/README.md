# Planner — Intelligent Weekly Planner (Chrome extension)

You put in what needs doing; Planner works out when to do it.

- **Tasks** — what you need to complete, how long each takes, how important it is, and an optional deadline.
- **Habits** — things you keep doing, on set days (piano, weekdays) or a number of times a week (exercise, 3×).
- **Fixed commitments** — time that's already taken: weekly (school, work, clubs) or one-off (dentist on Thursday).
- **Preferences** — your working hours (weekdays and weekends), when you focus best, the most task time
  in a day, how long you like to work before a break, gaps around commitments, free time to protect, and rest days.

From that it builds a realistic weekly timetable. It lives in Chrome's side panel, beside whatever page
you're on, and never sends you to a website. There's no account: everything is stored in your browser.

## Install it (about a minute)

1. Download **planner-extension.zip** and unzip it (or build it yourself, below).
2. In Chrome, open `chrome://extensions` and turn on **Developer mode** (top right).
3. Click **Load unpacked** and choose the unzipped folder (the one with `manifest.json` in it).
4. Pin it: puzzle-piece icon in the toolbar → pin **Planner**.

Click the icon (or press **Alt+Shift+P**) and the planner opens in the side panel. The first time, three
quick steps ask for your hours, your fixed commitments and your habits — tap the suggestions or add your own.

## Using it

- **Add a task**: type it and press Enter. Tap a length, a priority and a deadline, or just type them:
  `History essay 2h30 !high wed`. Anything with a time, like `Dentist thu 4pm`, becomes a fixed appointment.
- **Plan**: the week as a strip of days showing how full each is; tap a day to see its timeline. Today
  shows what's **Now** or **Next**. Every item says why it's there ("High priority · due in 2 days").
- **Tick things off** as you do them. **Not today** moves a task to tomorrow or later, or skips a habit
  for today (a 3×-a-week habit finds another day). If something doesn't happen, the work moves to the
  next free time on its own.
- **Tasks**: everything on your list with when it's planned, and anything that needs more time.
- **Routine**: your habits and fixed commitments.
- **Too much for the week?** Planner tells you what won't fit and offers one-tap fixes (allow another
  hour a day, keep a little less free time, use rest days).
- **Full timetable**: the expand icon opens the whole week as a calendar grid, still inside the extension.
- **Right-click** selected text on any page → **Add “…” to my tasks**.
- **Preferences** (gear icon): hours, focus time, limits, breaks, rest days; save the week as a calendar
  (.ics) file; erase everything.

## How it plans

It uses the same scheduler as the ASCEND app (`packages/domain`): commitments (with a gap either side) and
time outside your hours are never used; habits go on their days in their preferred time of day; tasks are
placed by deadline and priority in your best focus time, split into sittings no longer than you set, with
breaks between them, within your daily limit and keeping your free time. Today's plan stays put as the day
goes on; later days update whenever anything changes.

Permissions: `storage` (saving in this browser), `sidePanel` (opening in the side panel) and `contextMenus`
(the right-click option). No host permissions: it can't read or change the pages you visit.

## Build it yourself

From the repository root (Node 22):

```bash
npm ci
```
```bash
npm run build --workspace @ascend/chrome-extension
```

This makes `apps/chrome-extension/dist/` (load that folder) and `apps/chrome-extension/planner-extension.zip`.
Tests: `npm test --workspace @ascend/chrome-extension`.

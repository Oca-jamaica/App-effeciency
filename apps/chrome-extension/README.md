# ASCEND — Week Planner for Chrome

Add to-dos (with how long they take and how important they are) and ASCEND fits them into your week,
around school, your weekly habits (like piano practice) and your goals. It runs entirely in your
browser: no account, no server, and your data never leaves your computer.

## Install it (about a minute)

1. Get the extension folder: download **ascend-extension.zip** and unzip it (or build it yourself, below).
2. In Chrome, go to `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder (the one containing `manifest.json`).
5. Pin it: click the puzzle-piece icon in Chrome's toolbar, then the pin next to **ASCEND**.

The first time, a tab opens to set up your week: tap **+ School**, **+ Piano practice** and any goals,
or add your own. That's it.

## Using it

- **Click the icon** (or press **Alt+Shift+A**) and type a to-do, then Enter. Tap a length (15m–2h) and
  a priority if you like, or just type them: `History essay 1h !high fri`.
- **Today** shows what's next; tick things off as you do them.
- **My week** opens the full week calendar. Click anything for details, to mark it done, or to
  **Add to Google Calendar**. **Add week to Google Calendar** downloads the week as a file you can import
  (Google Calendar → Settings → Import & export).
- **Right-click** selected text on any web page → **Add “…” to my to-do list**.
- Missed something? It's moved to the next free time automatically. Too much for the week? It tells you.

## Build it yourself

From the repository root (Node 22):

```bash
npm ci
```
```bash
npm run build --workspace @ascend/chrome-extension
```

This makes `apps/chrome-extension/dist/` (load that folder) and `apps/chrome-extension/ascend-extension.zip`.
Tests: `npm test --workspace @ascend/chrome-extension`.

## How it plans

It uses the same scheduler as the ASCEND app (`packages/domain`): busy times are never planned over;
habits go on their days (or spread across the week for "3× a week"); goals get their weekly time spread
over the days left; to-dos are placed by deadline and priority within your daily limit, with breaks and
free time kept. Today's plan stays put as the day goes on; later days update as things change.

Permissions: `storage` (to save your list in this browser) and `contextMenus` (the right-click option).

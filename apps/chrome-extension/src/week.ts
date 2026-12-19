/** The full week, in a browser tab: a calendar of everything planned, with the to-do list beside it. */
import { addDays, parseTime, utcToLocalMinutes } from '../../../packages/domain/src/index.ts';
import { h, isEditing, mount, toast } from './dom.ts';
import { fmtDay, fmtTime, quickAdd, setupPanel, showItem, startApp, todoList, weeksAhead, type App } from './app.ts';
import { toIcs } from './ics.ts';
import { planWeek, weekOf, type WeekPlan } from './plan.ts';
import { formatMinutes } from './quickadd.ts';

const root = document.getElementById('app')!;
const HOUR = 46;
let shownWeek: string | null = null;
let setupOpen = location.hash === '#setup';
let built = false;

const nav = h('div', { class: 'week-nav' });
const side = h('div', { class: 'side-lists' });
const main = h('div', { class: 'week-main' });
const setupSlot = h('div');

function downloadIcs(app: App, week: WeekPlan): void {
  const items = week.days.flatMap((d) => d.items).filter((i) => i.kind !== 'busy' && i.end > app.now() && i.status !== 'done' && i.status !== 'missed');
  if (!items.length) return toast('Nothing left to add for this week');
  const url = URL.createObjectURL(new Blob([toIcs(items, app.now())], { type: 'text/calendar' }));
  const a = h('a', { href: url, download: `ascend-week-${week.start}.ics` });
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  toast('Saved. In Google Calendar: Settings → Import & export → Import this file.');
}

function grid(app: App, week: WeekPlan): HTMLElement {
  const s = app.state.settings;
  const startH = Math.floor(parseTime(s.dayStart) / 60);
  const endH = Math.ceil(parseTime(s.dayEnd) / 60);
  const today = app.today();
  const now = app.now();
  const height = (endH - startH) * HOUR;
  const top = (ms: number) => ((utcToLocalMinutes(ms, app.tz) - startH * 60) / 60) * HOUR;
  const hourLabel = (hr: number) => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(new Date(2000, 0, 1, hr));
  return h(
    'div',
    { class: 'grid', role: 'grid', 'aria-label': `Week of ${fmtDay(week.start, { day: 'numeric', month: 'long' })}` },
    h('div', { class: 'grid-head' }, h('div'), week.days.map((d) => {
      const work = d.items.filter((i) => i.kind !== 'busy').reduce((m, i) => m + (i.end - i.start) / 60_000, 0);
      return h('div', { class: `day-head${d.date === today ? ' is-today' : ''}` },
        h('div', { class: 'day-name' }, fmtDay(d.date, { weekday: 'short' })),
        h('div', { class: 'day-num' }, fmtDay(d.date, { day: 'numeric' })),
        h('div', { class: 'day-load' }, work ? formatMinutes(Math.round(work)) : ''));
    })),
    h('div', { class: 'grid-body', style: { height: `${height}px` } },
      h('div', { class: 'times' }, Array.from({ length: endH - startH }, (_, i) => h('div', { class: 'time', style: { top: `${i * HOUR}px` } }, hourLabel(startH + i)))),
      week.days.map((d) => h('div', { class: `col${d.date === today ? ' is-today' : ''}`, style: { backgroundSize: `100% ${HOUR}px` } },
        d.items.map((i) => {
          const y = Math.max(0, top(i.start));
          const end = Math.min(height, top(i.end));
          if (end <= 0 || y >= height) return null;
          const tall = end - y >= 34;
          return h('button', {
            type: 'button',
            class: `ev k-${i.kind} s-${i.status}`,
            style: { top: `${y}px`, height: `${Math.max(18, end - y - 2)}px` },
            title: `${i.title} · ${fmtTime(i.start, app.tz)}–${fmtTime(i.end, app.tz)}`,
            'aria-label': `${i.title}, ${fmtDay(d.date, { weekday: 'long' })} ${fmtTime(i.start, app.tz)} to ${fmtTime(i.end, app.tz)}${i.status === 'done' ? ', done' : ''}`,
            onClick: () => {
              if (i.kind !== 'busy') return showItem(app, i);
              setupOpen = true;
              render(app);
            },
          }, h('span', { class: 'ev-title' }, i.title), tall ? h('span', { class: 'ev-time' }, `${fmtTime(i.start, app.tz)}–${fmtTime(i.end, app.tz)}`) : null);
        }),
        d.date === today && top(now) > 0 && top(now) < height ? h('div', { class: 'now-line', style: { top: `${top(now)}px` } }) : null))),
  );
}

function progress(app: App, week: WeekPlan): HTMLElement | null {
  const items = week.days.flatMap((d) => d.items);
  const habits = app.state.habits.map((hb) => {
    const mine = items.filter((i) => i.kind === 'habit' && i.refId === hb.id);
    return { name: hb.name, done: mine.filter((i) => i.status === 'done').length, total: mine.length };
  });
  const goals = app.state.goals.map((g) => {
    const done = items.filter((i) => i.kind === 'goal' && i.refId === g.id && i.status === 'done').reduce((m, i) => m + (i.end - i.start) / 60_000, 0);
    return { name: g.title, done: Math.round(done), total: g.minutesPerWeek };
  });
  if (!habits.length && !goals.length) return null;
  const bar = (v: number) => h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(Math.min(1, v) * 100)}%` } }));
  return h('section', { class: 'card' },
    h('h3', null, 'This week'),
    habits.map((x) => h('div', { class: 'prog' }, h('div', { class: 'between' }, h('span', null, x.name), h('span', { class: 'muted small' }, `${x.done} of ${x.total}`)), bar(x.total ? x.done / x.total : 0))),
    goals.map((x) => h('div', { class: 'prog' }, h('div', { class: 'between' }, h('span', null, x.name), h('span', { class: 'muted small' }, `${formatMinutes(x.done)} of ${formatMinutes(x.total)}`)), bar(x.done / x.total))));
}

function render(app: App): void {
  const thisWeek = weekOf(app.today()).start;
  shownWeek ??= thisWeek;
  if (!app.state.settings.setupDone && !built) setupOpen = true;
  if (!built) {
    built = true;
    mount(
      root,
      h('header', { class: 'top' },
        h('div', { class: 'brand' }, 'ASCEND', h('span', { class: 'muted' }, ' · week planner')),
        nav),
      h('div', { class: 'layout' },
        h('aside', { class: 'side' }, quickAdd(app), side),
        main),
      setupSlot,
    );
  }
  const weeks = weeksAhead(app);
  const week = shownWeek === thisWeek ? weeks[0]! : shownWeek === addDays(thisWeek, 7) ? weeks[1]! : planWeek(app.state, shownWeek, app.now(), app.tz);

  mount(nav,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous week', onClick: () => { shownWeek = addDays(shownWeek!, -7); render(app); } }, '‹'),
    h('button', { type: 'button', class: 'link', onClick: () => { shownWeek = thisWeek; render(app); } }, shownWeek === thisWeek ? 'This week' : `Week of ${fmtDay(week.start, { day: 'numeric', month: 'short' })}`),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next week', onClick: () => { shownWeek = addDays(shownWeek!, 7); render(app); } }, '›'),
    h('span', { class: 'spacer' }),
    h('button', { type: 'button', class: 'btn', onClick: () => downloadIcs(app, week), title: 'Download this week as a calendar file to import into Google Calendar' }, 'Add week to Google Calendar'),
    h('button', { type: 'button', class: 'btn primary', onClick: () => { setupOpen = true; render(app); } }, 'Set up my week'));

  if (!isEditing(side)) {
    mount(side,
      h('section', { class: 'card' }, h('h3', null, 'To-do'), todoList(app, weeks)),
      progress(app, week));
  }

  mount(main,
    week.overflow.length ? h('div', { class: 'warn' },
      h('strong', null, 'Not enough time this week'),
      h('ul', null, week.overflow.map((o) => h('li', null, `${o.title}: ${formatMinutes(o.missingMinutes)} doesn’t fit`))),
      h('span', { class: 'small' }, 'Allow more to-do time per day in Set up, or move a deadline.')) : null,
    h('div', { class: 'legend' },
      h('span', { class: 'lg k-todo' }, 'To-do'), h('span', { class: 'lg k-habit' }, 'Habit'), h('span', { class: 'lg k-goal' }, 'Goal'), h('span', { class: 'lg k-busy' }, 'Busy')),
    h('div', { class: 'grid-wrap' }, grid(app, week)));

  if (setupOpen) {
    if (!isEditing(setupSlot)) {
      mount(setupSlot, h('div', { class: 'overlay', onClick: (e: Event) => { if (e.target === e.currentTarget) { setupOpen = false; history.replaceState(null, '', location.pathname); render(app); } } },
        h('div', { class: 'dialog wide', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Set up my week' },
          h('div', { class: 'between' }, h('h2', null, 'Set up my week'), h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close', onClick: () => { setupOpen = false; history.replaceState(null, '', location.pathname); render(app); } }, '✕')),
          h('p', { class: 'muted' }, 'Tell ASCEND what your week looks like. Tap the suggestions, or add your own. You can change this any time.'),
          setupPanel(app, () => { setupOpen = false; history.replaceState(null, '', location.pathname); render(app); toast('All set. Add to-dos and they’ll fit around all of this.'); }))));
    }
  } else mount(setupSlot);
}

window.addEventListener('hashchange', () => { if (location.hash === '#setup') { setupOpen = true; void startPromise.then(render); } });
const startPromise = startApp(render);

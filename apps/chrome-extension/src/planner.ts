/** The full timetable: the whole week at a glance, in a tab of its own (still part of the extension). */
import { addDays, parseTime, utcToLocalMinutes } from '../../../packages/domain/src/index.ts';
import { h, isEditing, mount, svg } from './dom.ts';
import { minutesOf, type WeekPlan } from './plan.ts';
import { quickAdd } from './ui/add.ts';
import { dur, fmtDay, fmtTime, startApp, thisWeekStart, weekLabel, type App } from './ui/core.ts';
import { overflowNotice } from './ui/days.ts';
import { openItem, sheet } from './ui/kit.ts';
import { settingsView } from './ui/settings.ts';

const root = document.getElementById('app')!;
const HOUR = 52;
let weekStart: string | null = null;
let built = false;
const nav = h('div', { class: 'tt-nav' });
const body = h('div', { class: 'tt-body' });

function grid(app: App, week: WeekPlan): HTMLElement {
  const today = app.today();
  const now = app.now();
  const p = app.state.prefs;
  const all = week.days.flatMap((d) => d.items);
  const firstItem = all.length ? Math.min(...all.map((i) => utcToLocalMinutes(i.start, app.tz))) : 24 * 60;
  const lastItem = all.length ? Math.max(...all.map((i) => utcToLocalMinutes(i.end, app.tz) || 24 * 60)) : 0;
  const startH = Math.floor(Math.min(parseTime(p.weekdayHours.start), parseTime(p.weekendHours.start), firstItem) / 60);
  const endH = Math.min(24, Math.ceil(Math.max(parseTime(p.weekdayHours.end), parseTime(p.weekendHours.end), lastItem) / 60));
  const height = (endH - startH) * HOUR;
  const y = (ms: number) => ((utcToLocalMinutes(ms, app.tz) - startH * 60) / 60) * HOUR;
  const hourLabel = (hr: number) => new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).format(new Date(2000, 0, 1, hr));
  return h('div', { class: 'tt-grid', role: 'grid', 'aria-label': `Week of ${weekLabel(week.start)}` },
    h('div', { class: 'tt-head' }, h('div'), week.days.map((d) => {
      const work = d.items.filter((i) => i.kind !== 'commitment').reduce((m, i) => m + minutesOf(i), 0);
      const marks = d.markers.filter((m) => m.kind !== 'due');
      return h('div', { class: `tt-day${d.date === today ? ' today' : ''}${d.holiday ? ' holiday' : ''}` },
        h('span', { class: 'tt-dn' }, fmtDay(d.date, { weekday: 'short' })),
        h('span', { class: 'tt-dd' }, fmtDay(d.date, { day: 'numeric' })),
        h('span', { class: 'tt-dl' }, work ? dur(work) : ''),
        marks.map((m) => h('span', { class: `tt-mark m-${m.kind}`, title: m.title }, m.kind === 'holiday' ? m.title : `${m.kind === 'test' ? 'Test' : 'Milestone'}: ${m.title}`)));
    })),
    h('div', { class: 'tt-cols', style: { height: `${height}px` } },
      h('div', { class: 'tt-times' }, Array.from({ length: endH - startH }, (_, i) => h('span', { style: { top: `${i * HOUR}px` } }, hourLabel(startH + i)))),
      week.days.map((d) => h('div', { class: `tt-col${d.date === today ? ' today' : ''}${d.holiday ? ' holiday' : ''}`, style: { backgroundSize: `100% ${HOUR}px` } },
        d.items.map((i) => {
          const top = Math.max(0, y(i.start));
          const bottom = Math.min(height, y(i.end));
          if (bottom <= 0 || top >= height) return null;
          return h('button', {
            type: 'button', class: `ev k-${i.kind} s-${i.status}`, style: { top: `${top}px`, height: `${Math.max(20, bottom - top - 2)}px` },
            'aria-label': `${i.title}, ${fmtDay(d.date, { weekday: 'long' })} ${fmtTime(i.start, app.tz)} to ${fmtTime(i.end, app.tz)}`,
            onClick: () => openItem(app, i),
          }, h('span', { class: 'ev-title' }, i.title), bottom - top >= 44 ? h('span', { class: 'ev-time' }, `${fmtTime(i.start, app.tz)}–${fmtTime(i.end, app.tz)}`) : null);
        }),
        d.date === today && y(now) > 0 && y(now) < height ? h('div', { class: 'now-line', style: { top: `${y(now)}px` } }) : null))));
}

function render(app: App): void {
  const thisWeek = thisWeekStart(app);
  weekStart ??= thisWeek;
  if (!built) {
    built = true;
    mount(root,
      h('header', { class: 'tt-top' },
        h('div', { class: 'brand' }, h('span', { class: 'mark' }, svg('M3 11.5 8 5.5l5 6', 14)), h('span', { class: 'brand-name' }, 'Planner')),
        h('div', { class: 'tt-qa' }, quickAdd(app, () => null).el),
        nav),
      body);
  }
  const week = app.week(weekStart);
  mount(nav,
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous week', onClick: () => { weekStart = addDays(weekStart!, -7); render(app); } }, svg('M10 3 5 8l5 5', 14)),
    h('button', { type: 'button', class: 'link', onClick: () => { weekStart = thisWeek; render(app); } }, weekStart === thisWeek ? `This week · ${weekLabel(weekStart)}` : weekLabel(weekStart)),
    h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next week', onClick: () => { weekStart = addDays(weekStart!, 7); render(app); } }, svg('M6 3l5 5-5 5', 14)),
    h('button', { type: 'button', class: 'btn', onClick: () => sheet('Settings', settingsView(app, week), { wide: true }) }, 'Settings'));
  if (isEditing(body)) return;
  mount(body,
    overflowNotice(app, week),
    h('div', { class: 'legend' }, h('span', { class: 'lg k-task' }, 'Tasks'), h('span', { class: 'lg k-homework' }, 'Homework'), h('span', { class: 'lg k-goal' }, 'Goals'), h('span', { class: 'lg k-habit' }, 'Habits'), h('span', { class: 'lg k-watch' }, 'To watch'), h('span', { class: 'lg k-commitment' }, 'Commitments')),
    h('div', { class: 'tt-wrap' }, grid(app, week)));
}

void startApp(render);

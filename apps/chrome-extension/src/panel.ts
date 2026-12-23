/** The side panel: the whole planner beside whatever page you're on. */
import { addDays } from '../../../packages/domain/src/index.ts';
import { h, isEditing, mount, svg } from './dom.ts';
import { dur, fmtDay, startApp, thisWeekStart, weekLabel, type App } from './ui/core.ts';
import { dayStrip, dayTimeline, nowCard, onboarding, overflowNotice, preferencesView, quickAdd, routineView, tasksView } from './ui/views.ts';
import { minutesOf } from './plan.ts';

type Tab = 'plan' | 'tasks' | 'routine';
const root = document.getElementById('app')!;
let tab: Tab = 'plan';
let showPrefs = false;
let weekStart: string | null = null;
let selected: string | null = null;
let obStep = 0;
let built = false;

const header = h('header', { class: 'hd' });
const qaSlot = h('div', { class: 'qa-slot' });
const tabsEl = h('nav', { class: 'tabs', role: 'tablist' });
const main = h('main', { class: 'main' });

function openTimetable(): void {
  const url = 'planner.html';
  if (typeof chrome !== 'undefined' && chrome.tabs) void chrome.tabs.create({ url: chrome.runtime.getURL(url) });
  else window.open(url, '_blank');
}

const MARK = 'M3 11.5 8 5.5l5 6';

function render(app: App): void {
  if (!built) {
    built = true;
    qaSlot.appendChild(quickAdd(app));
    mount(root, header, qaSlot, tabsEl, main);
  }
  const thisWeek = thisWeekStart(app);
  weekStart ??= thisWeek;
  const week = app.week(weekStart);
  if (!selected || selected < week.start || selected > week.end) selected = weekStart === thisWeek ? app.today() : week.start;
  const onboardingNow = !app.state.onboarded;

  mount(header,
    h('div', { class: 'brand' }, h('span', { class: 'mark' }, svg(MARK, 14)), h('span', null, h('span', { class: 'brand-name' }, 'Planner'), h('span', { class: 'brand-sub' }, onboardingNow ? 'Set up' : showPrefs ? 'Preferences' : weekStart === thisWeek ? `This week · ${weekLabel(weekStart)}` : weekLabel(weekStart)))),
    onboardingNow ? null : h('div', { class: 'hd-actions' },
      showPrefs ? null : h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous week', title: 'Previous week', onClick: () => { weekStart = addDays(weekStart!, -7); selected = null; render(app); } }, svg('M10 3 5 8l5 5', 14)),
      showPrefs ? null : h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next week', title: 'Next week', onClick: () => { weekStart = addDays(weekStart!, 7); selected = null; render(app); } }, svg('M6 3l5 5-5 5', 14)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Open the full timetable', title: 'Open the full timetable', onClick: openTimetable }, svg('M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3', 14)),
      h('button', { type: 'button', class: `icon-btn${showPrefs ? ' on' : ''}`, 'aria-label': 'Preferences', title: 'Preferences', onClick: () => { showPrefs = !showPrefs; render(app); } }, svg('M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1', 15))));

  qaSlot.hidden = onboardingNow || showPrefs;
  if (onboardingNow) {
    tabsEl.hidden = true;
    if (!isEditing(main)) mount(main, onboarding(app, obStep, (s) => { obStep = s; render(app); }));
    return;
  }
  if (showPrefs) {
    tabsEl.hidden = true;
    if (!isEditing(main)) mount(main, h('button', { type: 'button', class: 'back', onClick: () => { showPrefs = false; render(app); } }, svg('M10 3 5 8l5 5', 12), 'Back to my week'), preferencesView(app, week));
    return;
  }
  tabsEl.hidden = false;
  const open = app.state.tasks.filter((t) => !t.done).length;
  const tabBtn = (t: Tab, label: string) => h('button', { type: 'button', role: 'tab', 'aria-selected': String(tab === t), class: tab === t ? 'on' : '', onClick: () => { tab = t; render(app); } }, label);
  mount(tabsEl, tabBtn('plan', 'Plan'), tabBtn('tasks', open ? `Tasks · ${open}` : 'Tasks'), tabBtn('routine', 'Routine'));
  if (isEditing(main)) return;

  if (tab === 'tasks') return mount(main, tasksView(app));
  if (tab === 'routine') return mount(main, routineView(app));
  const day = week.days.find((d) => d.date === selected)!;
  const work = day.items.filter((i) => i.kind !== 'commitment').reduce((m, i) => m + minutesOf(i), 0);
  const fixed = day.items.filter((i) => i.kind === 'commitment').reduce((m, i) => m + minutesOf(i), 0);
  const free = Math.max(0, day.dayMinutes - work - fixed);
  mount(main,
    overflowNotice(app, week),
    dayStrip(app, week, selected, (d) => { selected = d; render(app); }),
    h('div', { class: 'day-head' },
      h('h2', null, day.date === app.today() ? 'Today' : fmtDay(day.date, { weekday: 'long' }), h('span', { class: 'day-date' }, fmtDay(day.date, { day: 'numeric', month: 'long' }))),
      h('span', { class: 'muted small' }, work ? `${dur(work)} planned · ${dur(free)} free` : `${dur(free)} free`)),
    day.date === app.today() ? nowCard(app, day) : null,
    dayTimeline(app, day));
}

void startApp(render);

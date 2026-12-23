/** The side panel: the whole planner beside whatever page you're on. */
import { addDays } from '../../../packages/domain/src/index.ts';
import { h, isEditing, mount, svg } from './dom.ts';
import { monthOf } from './progress.ts';
import type { EntryType } from './quickadd.ts';
import { quickAdd } from './ui/add.ts';
import { auditView } from './ui/audit.ts';
import { startApp, thisWeekStart, weekLabel, type App } from './ui/core.ts';
import { plannedView, todayView } from './ui/days.ts';
import { homeworkView, tasksView, watchView } from './ui/lists.ts';
import { onboarding } from './ui/onboarding.ts';
import { goalsView, habitsView } from './ui/progress-views.ts';
import { settingsView } from './ui/settings.ts';

type Tab = 'today' | 'planned' | 'tasks' | 'homework' | 'goals' | 'habits' | 'watch';
type View = { kind: 'tabs' } | { kind: 'settings' } | { kind: 'audit'; month: string };
const TABS: { id: Tab; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'planned', label: 'Planned' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'homework', label: 'Homework' },
  { id: 'goals', label: 'Goals' },
  { id: 'habits', label: 'Habits' },
  { id: 'watch', label: 'To watch' },
];
const ADD_TYPE: Partial<Record<Tab, EntryType>> = { homework: 'homework', watch: 'watch' };

const root = document.getElementById('app')!;
let tab: Tab = (sessionStorageGet('tab') as Tab) || 'today';
let view: View = { kind: 'tabs' };
let weekStart: string | null = null;
let selected: string | null = null;
let obStep = 0;
let built = false;
let add: ReturnType<typeof quickAdd> | null = null;

const header = h('header', { class: 'hd' });
const qaSlot = h('div', { class: 'qa-slot' });
const tabsEl = h('nav', { class: 'tabs', role: 'tablist' });
const main = h('main', { class: 'main' });

function sessionStorageGet(key: string): string | null {
  try { return sessionStorage.getItem(`planner:${key}`); } catch { return null; }
}
function sessionStorageSet(key: string, value: string): void {
  try { sessionStorage.setItem(`planner:${key}`, value); } catch { /* not available */ }
}

function openTimetable(): void {
  if (typeof chrome !== 'undefined' && chrome.tabs) void chrome.tabs.create({ url: chrome.runtime.getURL('planner.html') });
  else window.open('planner.html', '_blank');
}

const MARK = 'M3 11.5 8 5.5l5 6';
const GEAR = 'M8 10.2a2.2 2.2 0 1 0 0-4.4 2.2 2.2 0 0 0 0 4.4ZM8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1';

function render(app: App): void {
  if (!built) {
    built = true;
    add = quickAdd(app, () => ADD_TYPE[tab] ?? null);
    qaSlot.appendChild(add.el);
    mount(root, header, qaSlot, tabsEl, main);
  }
  const thisWeek = thisWeekStart(app);
  weekStart ??= thisWeek;
  const week = app.week(weekStart);
  if (!selected || selected < week.start || selected > week.end) selected = weekStart === thisWeek ? app.today() : week.start;
  const onboardingNow = !app.state.onboarded;
  const subtitle = onboardingNow ? 'Set up' : view.kind === 'settings' ? 'Settings' : view.kind === 'audit' ? 'Monthly audit' : tab === 'planned' ? (weekStart === thisWeek ? `This week · ${weekLabel(weekStart)}` : weekLabel(weekStart)) : weekLabel(thisWeek);
  const icon = (label: string, path: string, on: boolean, onClick: () => void) => h('button', { type: 'button', class: `icon-btn${on ? ' on' : ''}`, 'aria-label': label, title: label, onClick }, svg(path, 15));

  mount(header,
    h('div', { class: 'brand' }, h('span', { class: 'mark' }, svg(MARK, 14)), h('span', null, h('span', { class: 'brand-name' }, 'Planner'), h('span', { class: 'brand-sub' }, subtitle))),
    onboardingNow ? null : h('div', { class: 'hd-actions' },
      view.kind === 'tabs' && tab === 'planned' ? icon('Previous week', 'M10 3 5 8l5 5', false, () => { weekStart = addDays(weekStart!, -7); selected = null; render(app); }) : null,
      view.kind === 'tabs' && tab === 'planned' ? icon('Next week', 'M6 3l5 5-5 5', false, () => { weekStart = addDays(weekStart!, 7); selected = null; render(app); }) : null,
      icon('Monthly audit', 'M3 13V8M8 13V3M13 13v-7', view.kind === 'audit', () => { view = view.kind === 'audit' ? { kind: 'tabs' } : { kind: 'audit', month: monthOf(app.today()) }; render(app); }),
      icon('Open the full timetable', 'M3 6V3h3M13 6V3h-3M3 10v3h3M13 10v3h-3', false, openTimetable),
      icon('Settings', GEAR, view.kind === 'settings', () => { view = view.kind === 'settings' ? { kind: 'tabs' } : { kind: 'settings' }; render(app); })));

  qaSlot.hidden = onboardingNow || view.kind !== 'tabs';
  tabsEl.hidden = onboardingNow || view.kind !== 'tabs';
  if (isEditing(main)) return;
  if (onboardingNow) return mount(main, onboarding(app, obStep, (s) => { obStep = s; render(app); }));
  const back = h('button', { type: 'button', class: 'back', onClick: () => { view = { kind: 'tabs' }; render(app); } }, svg('M10 3 5 8l5 5', 12), 'Back');
  if (view.kind === 'settings') return mount(main, back, settingsView(app, app.week(thisWeek)));
  if (view.kind === 'audit') return mount(main, back, auditView(app, view.month, (m) => { view = { kind: 'audit', month: m }; render(app); }));

  const openTasks = app.state.tasks.filter((t) => !t.done && t.kind !== 'homework').length;
  const openHw = app.state.tasks.filter((t) => !t.done && t.kind === 'homework').length;
  const count: Partial<Record<Tab, number>> = { tasks: openTasks, homework: openHw, watch: app.state.watch.filter((w) => !w.watched).length };
  mount(tabsEl, TABS.map((t) => h('button', {
    type: 'button', role: 'tab', 'aria-selected': String(tab === t.id), class: tab === t.id ? 'on' : '',
    onClick: () => { tab = t.id; sessionStorageSet('tab', t.id); add?.refresh(); render(app); (tabsEl.querySelector('.on') as HTMLElement | null)?.scrollIntoView({ inline: 'nearest', block: 'nearest' }); },
  }, t.label, count[t.id] ? h('span', { class: 'count' }, String(count[t.id])) : null)));

  const viewFor: Record<Tab, () => HTMLElement> = {
    today: () => todayView(app, app.week(thisWeek), (m) => { view = { kind: 'audit', month: m }; render(app); }),
    planned: () => plannedView(app, week, selected!, (d) => { selected = d; render(app); }),
    tasks: () => tasksView(app),
    homework: () => homeworkView(app),
    goals: () => goalsView(app),
    habits: () => habitsView(app),
    watch: () => watchView(app),
  };
  mount(main, viewFor[tab]());
}

void startApp(render);

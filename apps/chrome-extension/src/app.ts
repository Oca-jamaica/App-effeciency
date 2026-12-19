/** Shared by the popup and the week page: the data, quick add, the to-do list, setup and item details. */
import { addDays } from '../../../packages/domain/src/index.ts';
import { checkbox, chips, h, svg, toast, type Child } from './dom.ts';
import { googleCalendarLink } from './ics.ts';
import {
  BUSY_PRESETS, GOAL_PRESETS, HABIT_PRESETS, PRIORITY_LABEL, uid, type Busy, type Goal, type Habit, type Priority, type State, type Todo,
} from './model.ts';
import { dateOf, localTimeZone, nextSlotFor, planWeek, replanToday, toggleBlock, weekOf, type PlanItem, type WeekPlan } from './plan.ts';
import { formatMinutes, parseTodo } from './quickadd.ts';
import { loadState, onExternalChange, saveState } from './store.ts';

export interface App {
  state: State;
  tz: string;
  now: () => number;
  today: () => string;
  update: (fn: (s: State) => State, message?: string, undo?: State) => void;
}

/** Loads the data, keeps today's plan current, and re-renders when anything changes (here or in another tab). */
export async function startApp(render: (app: App) => void): Promise<App> {
  const tz = localTimeZone();
  let lastSaved = '';
  const app: App = {
    state: await loadState(),
    tz,
    now: () => Date.now(),
    today: () => dateOf(Date.now(), tz),
    update(fn, message, undo) {
      const before = app.state;
      app.state = replanToday(fn(app.state), Date.now(), tz);
      persist();
      render(app);
      if (message) toast(message, undo ? () => app.update(() => undo ?? before) : undefined);
    },
  };
  const persist = () => {
    lastSaved = JSON.stringify(app.state);
    void saveState(app.state);
  };
  const refresh = () => {
    const next = replanToday(app.state, Date.now(), tz);
    if (JSON.stringify(next) !== JSON.stringify(app.state)) {
      app.state = next;
      persist();
    }
  };
  refresh();
  render(app);
  onExternalChange(async () => {
    const s = await loadState();
    if (JSON.stringify(s) === lastSaved) return;
    app.state = s;
    lastSaved = JSON.stringify(s);
    render(app);
  });
  // As time passes, finished slots become "missed" and their work moves later.
  setInterval(() => {
    const before = JSON.stringify(app.state);
    refresh();
    if (JSON.stringify(app.state) !== before) render(app);
  }, 5 * 60_000);
  return app;
}

// ───────────────────────────── formatting ─────────────────────────────

export function fmtTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(ms);
}
export function fmtDay(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, opts);
}
export function whenLabel(item: PlanItem, app: App): string {
  const today = app.today();
  const day = item.date === today ? 'Today' : item.date === addDays(today, 1) ? 'Tomorrow' : fmtDay(item.date, { weekday: 'short' });
  return `${day} ${fmtTime(item.start, app.tz)}`;
}
export const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]! }));
export function daysLabel(days: readonly number[]): string {
  const s = new Set(days);
  if (s.size === 7) return 'Every day';
  if (s.size === 5 && [1, 2, 3, 4, 5].every((d) => s.has(d))) return 'Weekdays';
  if (s.size === 2 && s.has(0) && s.has(6)) return 'Weekends';
  return DAY_OPTIONS.filter((d) => s.has(d.value)).map((d) => d.label).join(', ');
}
export const habitSchedule = (h: Habit) => (h.days.length ? daysLabel(h.days) : `${h.timesPerWeek ?? 1}× a week`);

/** This week and next, planned: used for "when is this happening" next to each to-do. */
export function weeksAhead(app: App): WeekPlan[] {
  const start = weekOf(app.today()).start;
  return [planWeek(app.state, start, app.now(), app.tz), planWeek(app.state, addDays(start, 7), app.now(), app.tz)];
}

// ───────────────────────────── quick add ─────────────────────────────

const LENGTHS = [15, 30, 60, 120].map((m) => ({ value: m, label: formatMinutes(m) }));
const PRIORITIES = (['low', 'normal', 'high'] as const).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }));

/** The one thing you do most: type a to-do and press Enter. Length and priority are optional taps. */
export function quickAdd(app: App): HTMLElement {
  let minutes = 30;
  let priority: Priority = 'normal';
  const hint = h('p', { class: 'hint', 'aria-live': 'polite' }, 'Tip: type “Essay 1h !high fri” and it fills in the rest.');
  const input = h('input', { class: 'input big', id: 'quick-add', type: 'text', maxlength: '200', autocomplete: 'off', placeholder: 'Add a to-do…', 'aria-label': 'Add a to-do' });
  const lengthRow = h('div');
  const priorityRow = h('div');
  const drawRows = () => {
    lengthRow.replaceChildren(chips(LENGTHS, minutes, (v) => { minutes = v; drawRows(); }, 'How long'));
    priorityRow.replaceChildren(chips(PRIORITIES, priority, (v) => { priority = v; drawRows(); }, 'Priority'));
  };
  drawRows();
  const preview = () => {
    const p = input.value.trim() ? parseTodo(input.value, app.today(), { minutes, priority }) : null;
    hint.textContent = p?.understood.length ? `Got it: ${p.understood.join(' · ')}` : 'Tip: type “Essay 1h !high fri” and it fills in the rest.';
  };
  const add = () => {
    const p = parseTodo(input.value, app.today(), { minutes, priority });
    if (!p) return input.focus();
    const todo: Todo = { id: uid(), title: p.title, minutes: p.minutes, priority: p.priority, due: p.due, done: false, doneAt: null, createdAt: new Date().toISOString() };
    input.value = '';
    preview();
    app.update((s) => ({ ...s, todos: [...s.todos, todo] }));
    const slot = nextSlotFor(weeksAhead(app), todo.id, app.now());
    toast(slot ? `Added · planned ${whenLabel(slot, app)}` : 'Added · no free time for it yet this week');
  };
  input.addEventListener('input', preview);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  return h(
    'section',
    { class: 'quick', 'aria-label': 'Add a to-do' },
    h('div', { class: 'quick-row' }, input, h('button', { type: 'button', class: 'btn primary', onClick: add, 'aria-label': 'Add to-do' }, 'Add')),
    h('div', { class: 'quick-opts' }, lengthRow, priorityRow),
    hint,
  );
}

// ───────────────────────────── to-do list ─────────────────────────────

export function todoList(app: App, weeks: WeekPlan[]): HTMLElement {
  const now = app.now();
  const open = app.state.todos.filter((t) => !t.done);
  const recentDone = app.state.todos.filter((t) => t.done && t.doneAt && Date.parse(t.doneAt) > now - 2 * 86400_000);
  const slots = new Map(open.map((t) => [t.id, nextSlotFor(weeks, t.id, now)]));
  open.sort((a, b) => (slots.get(a.id)?.start ?? Infinity) - (slots.get(b.id)?.start ?? Infinity) || a.createdAt.localeCompare(b.createdAt));
  if (!open.length && !recentDone.length) {
    return h('p', { class: 'empty' }, 'Nothing on your list. Add a to-do above and it’s planned into your week automatically.');
  }
  const row = (t: Todo) => {
    const slot = slots.get(t.id);
    const toggle = () =>
      app.update((s) => ({ ...s, todos: s.todos.map((x) => (x.id === t.id ? { ...x, done: !x.done, doneAt: x.done ? null : new Date().toISOString() } : x)) }), t.done ? undefined : `Done: ${t.title}`, t.done ? undefined : app.state);
    const remove = () => app.update((s) => ({ ...s, todos: s.todos.filter((x) => x.id !== t.id), blocks: s.blocks.filter((b) => !(b.refType === 'todo' && b.refId === t.id)) }), `Deleted “${t.title}”`, app.state);
    const meta: Child[] = [formatMinutes(t.minutes)];
    if (t.priority !== 'normal') meta.push(h('span', { class: `pri pri-${t.priority}` }, PRIORITY_LABEL[t.priority]));
    if (t.due) meta.push(`due ${fmtDay(t.due, { weekday: 'short', day: 'numeric', month: 'short' })}`);
    return h(
      'li',
      { class: `todo${t.done ? ' is-done' : ''}` },
      checkbox(t.done, `Mark ${t.title} ${t.done ? 'not done' : 'done'}`, toggle),
      h('div', { class: 'todo-main' },
        h('div', { class: 'todo-title' }, t.title),
        h('div', { class: 'todo-meta' }, ...meta.flatMap((m, i) => (i ? [' · ', m] : [m])))),
      t.done ? null : h('span', { class: `when${slot ? '' : ' warn'}` }, slot ? whenLabel(slot, app) : 'No time yet'),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Delete ${t.title}`, onClick: remove }, svg('M4 4l8 8M12 4l-8 8')),
    );
  };
  return h('ul', { class: 'todos' }, open.map(row), recentDone.map(row));
}

// ───────────────────────────── item details ─────────────────────────────

/** Details for one item in the plan: tick it off, add it to Google Calendar, or remove a to-do. */
export function showItem(app: App, item: PlanItem): void {
  const close = () => overlay.remove();
  const isSaved = !!item.blockId;
  const done = item.status === 'done';
  const kindLabel = item.kind === 'todo' ? 'To-do' : item.kind === 'habit' ? 'Weekly habit' : item.kind === 'goal' ? 'Weekly goal' : 'Busy';
  const actions: Child[] = [];
  if (isSaved && item.kind !== 'busy') {
    actions.push(h('button', { type: 'button', class: 'btn primary', onClick: () => { close(); app.update((s) => toggleBlock(s, item.blockId!, app.now(), app.tz), done ? 'Marked not done' : `Nice — ${item.title} done`); } }, done ? 'Mark not done' : 'Done'));
  }
  if (item.kind !== 'busy') {
    actions.push(h('a', { class: 'btn', href: googleCalendarLink(item), target: '_blank', rel: 'noopener noreferrer' }, 'Add to Google Calendar'));
  }
  if (item.kind === 'todo' && item.refId) {
    const id = item.refId;
    actions.push(h('button', { type: 'button', class: 'btn danger', onClick: () => { close(); app.update((s) => ({ ...s, todos: s.todos.filter((t) => t.id !== id), blocks: s.blocks.filter((b) => !(b.refType === 'todo' && b.refId === id)) }), `Deleted “${item.title}”`, app.state); } }, 'Delete to-do'));
  }
  const overlay = h(
    'div',
    { class: 'overlay', onClick: (e: Event) => { if (e.target === overlay) close(); } },
    h('div', { class: 'dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': item.title },
      h('div', { class: 'eyebrow' }, kindLabel, item.status === 'preview' ? ' · planned' : item.status === 'missed' ? ' · not done' : done ? ' · done' : ''),
      h('h2', null, item.title),
      h('p', { class: 'muted' }, `${fmtDay(item.date, { weekday: 'long', day: 'numeric', month: 'long' })} · ${fmtTime(item.start, app.tz)}–${fmtTime(item.end, app.tz)}`),
      item.status === 'missed' ? h('p', { class: 'muted small' }, 'This didn’t happen, so the work has been planned again later.') : null,
      item.status === 'preview' ? h('p', { class: 'muted small' }, 'Later days update automatically as your plans change.') : null,
      h('div', { class: 'actions' }, actions, h('button', { type: 'button', class: 'btn ghost', onClick: close }, 'Close'))),
  );
  document.addEventListener('keydown', function esc(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', esc); } });
  document.body.appendChild(overlay);
  (overlay.querySelector('.btn') as HTMLElement | null)?.focus();
}

// ───────────────────────────── setup ─────────────────────────────

const HABIT_LENGTHS = [15, 20, 30, 45, 60, 90].map((m) => ({ value: m, label: formatMinutes(m) }));
const GOAL_HOURS = [60, 120, 180, 300, 480].map((m) => ({ value: m, label: `${formatMinutes(m)} a week` }));

/** One page to describe your week: busy times, weekly habits, goals and your day. Presets make it a few taps. */
export function setupPanel(app: App, onDone: () => void): HTMLElement {
  const s = app.state;
  const removeBtn = (label: string, fn: () => void) => h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${label}`, onClick: fn }, svg('M4 4l8 8M12 4l-8 8'));

  // Busy times
  const busyForm = (() => {
    let days = [1, 2, 3, 4, 5];
    const name = h('input', { class: 'input', id: 'busy-name', maxlength: '60', placeholder: 'e.g. School' });
    const from = h('input', { class: 'input', id: 'busy-from', type: 'time', value: '08:30', 'aria-label': 'From' });
    const to = h('input', { class: 'input', id: 'busy-to', type: 'time', value: '15:30', 'aria-label': 'To' });
    const dayRow = h('div');
    const draw = () => dayRow.replaceChildren(chips(DAY_OPTIONS, days, (d) => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; draw(); }, 'Days'));
    draw();
    const add = () => {
      if (!name.value.trim()) return toast('Give it a name, like School');
      if (!days.length) return toast('Choose at least one day');
      if (!from.value || !to.value || to.value <= from.value) return toast('The end time must be after the start');
      const b: Busy = { id: uid(), label: name.value.trim().slice(0, 60), days, from: from.value, to: to.value };
      app.update((x) => ({ ...x, busy: [...x.busy, b] }), `${b.label} added — nothing will be planned then`);
    };
    return h('details', { class: 'own' }, h('summary', null, 'Add your own'), name, dayRow, h('div', { class: 'row2' }, from, to), h('button', { type: 'button', class: 'btn', onClick: add }, 'Add busy time'));
  })();

  // Habits
  const habitForm = (() => {
    let minutes = 30;
    let days = [1, 2, 3, 4, 5];
    let mode: 'days' | 'times' = 'days';
    let times = 3;
    let when: Habit['when'] = 'any';
    const name = h('input', { class: 'input', id: 'habit-name', maxlength: '80', placeholder: 'e.g. Piano practice' });
    const body = h('div', { class: 'stack' });
    const draw = () =>
      body.replaceChildren(
        chips(HABIT_LENGTHS, minutes, (v) => { minutes = v; draw(); }, 'How long'),
        chips([{ value: 'days', label: 'On set days' }, { value: 'times', label: 'Times a week' }] as const, mode, (v) => { mode = v; draw(); }, 'How often'),
        mode === 'days'
          ? chips(DAY_OPTIONS, days, (d) => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; draw(); }, 'Days')
          : chips([1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}×` })), times, (v) => { times = v; draw(); }, 'Times a week'),
        chips([{ value: 'any', label: 'Any time' }, { value: 'morning', label: 'Morning' }, { value: 'afternoon', label: 'Afternoon' }, { value: 'evening', label: 'Evening' }] as const, when, (v) => { when = v; draw(); }, 'Best time'),
      );
    draw();
    const add = () => {
      if (!name.value.trim()) return toast('Give the habit a name, like Piano practice');
      if (mode === 'days' && !days.length) return toast('Choose at least one day');
      const hb: Habit = { id: uid(), name: name.value.trim().slice(0, 80), minutes, days: mode === 'days' ? days : [], timesPerWeek: mode === 'times' ? times : null, when, createdAt: new Date().toISOString() };
      app.update((x) => ({ ...x, habits: [...x.habits, hb] }), `${hb.name} added to every week`);
    };
    return h('details', { class: 'own' }, h('summary', null, 'Add your own'), name, body, h('button', { type: 'button', class: 'btn', onClick: add }, 'Add habit'));
  })();

  // Goals
  const goalForm = (() => {
    let minutes = 120;
    const name = h('input', { class: 'input', id: 'goal-name', maxlength: '80', placeholder: 'e.g. Learn Spanish' });
    const row = h('div');
    const draw = () => row.replaceChildren(chips(GOAL_HOURS, minutes, (v) => { minutes = v; draw(); }, 'Time each week'));
    draw();
    const add = () => {
      if (!name.value.trim()) return toast('Name the goal, like Learn Spanish');
      const g: Goal = { id: uid(), title: name.value.trim().slice(0, 80), minutesPerWeek: minutes, createdAt: new Date().toISOString() };
      app.update((x) => ({ ...x, goals: [...x.goals, g] }), `${g.title}: ${formatMinutes(minutes)} a week, spread across your days`);
    };
    return h('details', { class: 'own' }, h('summary', null, 'Add your own'), name, row, h('button', { type: 'button', class: 'btn', onClick: add }, 'Add goal'));
  })();

  const presetChips = <T extends { label?: string; name?: string; title?: string }>(presets: readonly T[], taken: (p: T) => boolean, add: (p: T) => void, describe: (p: T) => string) =>
    h('div', { class: 'chips' }, presets.filter((p) => !taken(p)).map((p) => h('button', { type: 'button', class: 'chip add', onClick: () => add(p), title: describe(p) }, `+ ${p.label ?? p.name ?? p.title} `, h('span', { class: 'chip-sub' }, describe(p)))));

  const set = (patch: Partial<State['settings']>) => app.update((x) => ({ ...x, settings: { ...x.settings, ...patch } }));

  return h(
    'div',
    { class: 'setup' },
    h('section', null,
      h('h3', null, '1. When are you busy?'),
      h('p', { class: 'muted small' }, 'School, work, a morning routine. Nothing gets planned over these.'),
      presetChips(BUSY_PRESETS, (p) => s.busy.some((b) => b.label === p.label), (p) => app.update((x) => ({ ...x, busy: [...x.busy, { ...p, id: uid() }] }), `${p.label} added`), (p) => `${daysLabel(p.days)} ${p.from}–${p.to}`),
      s.busy.length ? h('ul', { class: 'mini' }, s.busy.map((b) => h('li', null, h('div', null, h('strong', null, b.label), h('span', { class: 'muted small' }, ` ${daysLabel(b.days)} · ${b.from}–${b.to}`)), removeBtn(b.label, () => app.update((x) => ({ ...x, busy: x.busy.filter((y) => y.id !== b.id) }), `${b.label} removed`, app.state))))) : null,
      busyForm),
    h('section', null,
      h('h3', null, '2. Weekly habits'),
      h('p', { class: 'muted small' }, 'Things you do every week, like piano practice. They’re planned on the right days.'),
      presetChips(HABIT_PRESETS, (p) => s.habits.some((x) => x.name === p.name), (p) => app.update((x) => ({ ...x, habits: [...x.habits, { ...p, id: uid(), createdAt: new Date().toISOString() }] }), `${p.name} added`), (p) => `${formatMinutes(p.minutes)} · ${p.days.length ? daysLabel(p.days) : `${p.timesPerWeek}× a week`}`),
      s.habits.length ? h('ul', { class: 'mini' }, s.habits.map((hb) => h('li', null, h('div', null, h('strong', null, hb.name), h('span', { class: 'muted small' }, ` ${formatMinutes(hb.minutes)} · ${habitSchedule(hb)}`)), removeBtn(hb.name, () => app.update((x) => ({ ...x, habits: x.habits.filter((y) => y.id !== hb.id), blocks: x.blocks.filter((b) => !(b.refType === 'habit' && b.refId === hb.id && b.status === 'planned')) }), `${hb.name} removed`, app.state))))) : null,
      habitForm),
    h('section', null,
      h('h3', null, '3. Goals'),
      h('p', { class: 'muted small' }, 'Things you want to put time into every week. The time is spread across your days.'),
      presetChips(GOAL_PRESETS, (p) => s.goals.some((g) => g.title === p.title), (p) => app.update((x) => ({ ...x, goals: [...x.goals, { ...p, id: uid(), createdAt: new Date().toISOString() }] }), `${p.title} added`), (p) => `${formatMinutes(p.minutesPerWeek)} a week`),
      s.goals.length ? h('ul', { class: 'mini' }, s.goals.map((g) => h('li', null, h('div', null, h('strong', null, g.title), h('span', { class: 'muted small' }, ` ${formatMinutes(g.minutesPerWeek)} a week`)), removeBtn(g.title, () => app.update((x) => ({ ...x, goals: x.goals.filter((y) => y.id !== g.id), blocks: x.blocks.filter((b) => !(b.refType === 'goal' && b.refId === g.id && b.status === 'planned')) }), `${g.title} removed`, app.state))))) : null,
      goalForm),
    h('section', null,
      h('h3', null, '4. Your day'),
      h('div', { class: 'row2' },
        h('label', { class: 'field' }, h('span', null, 'Plan from'), h('input', { class: 'input', id: 'day-start', type: 'time', value: s.settings.dayStart, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v && v < s.settings.dayEnd) set({ dayStart: v }); } })),
        h('label', { class: 'field' }, h('span', null, 'Until'), h('input', { class: 'input', id: 'day-end', type: 'time', value: s.settings.dayEnd, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v && v > s.settings.dayStart) set({ dayEnd: v }); } }))),
      h('span', { class: 'field-label' }, 'Most to-do time in one day'),
      chips([2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}h` })), s.settings.maxHoursPerDay, (v) => set({ maxHoursPerDay: v }), 'Most to-do time in one day'),
      h('span', { class: 'field-label' }, 'Free time to keep each day'),
      chips([30, 60, 90, 120].map((m) => ({ value: m, label: formatMinutes(m) })), s.settings.freeMinutes, (v) => set({ freeMinutes: v }), 'Free time to keep each day')),
    h('button', { type: 'button', class: 'btn primary wide', onClick: () => { if (!app.state.settings.setupDone) set({ setupDone: true }); onDone(); } }, 'Done'),
  );
}

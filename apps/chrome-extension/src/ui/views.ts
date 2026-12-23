/** The planner's building blocks, shared by the side panel and the full timetable. */
import { addDays, enumerateDates } from '../../../../packages/domain/src/index.ts';
import { checkbox, chips, h, mount, svg, toast, type Child } from '../dom.ts';
import { toIcs } from '../ics.ts';
import {
  COMMITMENT_PRESETS, HABIT_PRESETS, PRIORITY_LABEL, WHEN_LABEL, emptyState, uid,
  type Commitment, type Habit, type Priority, type State, type Task, type When,
} from '../model.ts';
import { doneMinutes, habitStatusOn, minutesOf, nextSlotFor, notToday, toggleBlock, type DayPlan, type PlanItem, type WeekPlan } from '../plan.ts';
import { parseEntry } from '../quickadd.ts';
import { DAY_OPTIONS, daysLabel, dur, fmtDay, fmtTime, relDay, thisWeekStart, type App } from './core.ts';

const X_ICON = 'M4 4l8 8M12 4l-8 8';
const PRIORITIES = (['low', 'medium', 'high'] as const).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }));
const WHENS = (['any', 'morning', 'afternoon', 'evening'] as const).map((w) => ({ value: w, label: WHEN_LABEL[w] }));

const iconBtn = (label: string, path: string, onClick: () => void, extra = '') =>
  h('button', { type: 'button', class: `icon-btn ${extra}`, 'aria-label': label, title: label, onClick }, svg(path, 14));

// ───────────────────────────── quick add ─────────────────────────────

/** The one thing you do most: type a task and press Enter. Length, priority and deadline are optional. */
export function quickAdd(app: App): HTMLElement {
  let minutes = 30;
  let priority: Priority = 'medium';
  let due = '';
  const today = () => app.today();
  const input = h('input', { class: 'qa-input', id: 'quick-add', type: 'text', maxlength: '200', autocomplete: 'off', spellcheck: 'false', placeholder: 'Add a task…', 'aria-label': 'Add a task' });
  const hint = h('p', { class: 'qa-hint', 'aria-live': 'polite' });
  const opts = h('div', { class: 'qa-opts' });
  const dueSelect = () => {
    const t = today();
    const options = [{ v: '', l: 'No deadline' }, { v: t, l: 'Today' }, { v: addDays(t, 1), l: 'Tomorrow' }, ...[2, 3, 4, 5, 6].map((n) => ({ v: addDays(t, n), l: fmtDay(addDays(t, n), { weekday: 'long' }) })), { v: addDays(t, 7), l: 'In a week' }];
    const sel = h('select', { class: 'qa-due', 'aria-label': 'Deadline', onChange: (e: Event) => { due = (e.target as HTMLSelectElement).value; preview(); } }, options.map((o) => h('option', { value: o.v }, o.l)));
    sel.value = due;
    return sel;
  };
  const keep = (el: HTMLElement) => { el.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault(); }); return el; };
  const drawOpts = () =>
    opts.replaceChildren(
      keep(chips([15, 30, 60, 120, 180].map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; drawOpts(); preview(); input.focus(); }, 'How long')),
      h('div', { class: 'qa-row' }, keep(chips(PRIORITIES, priority, (v) => { priority = v; drawOpts(); preview(); input.focus(); }, 'Priority')), dueSelect()),
    );
  const parse = () => parseEntry(input.value, today(), { minutes, priority });
  const preview = () => {
    const p = input.value.trim() ? parse() : null;
    hint.textContent = !p ? 'Try “Essay 2h !high fri” — or “Dentist thu 4pm” for a fixed appointment.' : p.kind === 'commitment' ? `Fixed appointment · ${p.understood.join(' · ')}` : p.understood.length ? `Got it · ${p.understood.join(' · ')}` : 'Press Enter to add';
  };
  const add = () => {
    const p = parse();
    if (!p) return input.focus();
    input.value = '';
    if (p.kind === 'commitment') {
      const c: Commitment = { id: uid(), title: p.title, from: p.from, to: p.to, days: [], date: p.date };
      app.update((s) => ({ ...s, commitments: [...s.commitments, c] }), `${c.title} added · ${relDay(c.date!, today())} ${c.from}–${c.to}. Your plan works around it.`);
    } else {
      const task: Task = { id: uid(), title: p.title, minutes: p.minutes, priority: p.priority, due: p.due ?? (due || null), notBefore: null, done: false, doneAt: null, createdAt: new Date().toISOString() };
      app.update((s) => ({ ...s, tasks: [...s.tasks, task] }));
      const start = thisWeekStart(app);
      const slot = nextSlotFor([app.week(start), app.week(addDays(start, 7))], task.id, app.now());
      toast(slot ? `Planned for ${relDay(slot.date, today())} at ${fmtTime(slot.start, app.tz)}` : 'Added — there isn’t room for it yet. See Tasks.');
    }
    due = '';
    drawOpts();
    preview();
  };
  input.addEventListener('input', preview);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  const wrap = h('section', { class: 'qa', 'aria-label': 'Add a task' },
    h('div', { class: 'qa-bar' },
      svg('M8 3v10M3 8h10', 15),
      input,
      h('button', { type: 'button', class: 'qa-go', 'aria-label': 'Add', onClick: add }, svg('M3 8h9M8.5 4l4 4-4 4', 14))),
    h('div', { class: 'qa-more' }, opts, hint));
  input.addEventListener('focus', () => wrap.classList.add('open'));
  input.addEventListener('blur', () => { if (!input.value) setTimeout(() => { if (document.activeElement !== input && !input.value) wrap.classList.remove('open'); }, 150); });
  drawOpts();
  preview();
  return wrap;
}

// ───────────────────────────── sheets ─────────────────────────────

export function sheet(title: string, body: Child, opts: { wide?: boolean; onClose?: () => void } = {}): { el: HTMLElement; close: () => void } {
  const close = () => {
    overlay.remove();
    document.removeEventListener('keydown', esc);
    opts.onClose?.();
  };
  const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  const overlay = h('div', { class: 'overlay', onClick: (e: Event) => { if (e.target === overlay) close(); } },
    h('div', { class: `sheet${opts.wide ? ' wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h2', null, title), iconBtn('Close', X_ICON, () => close())),
      body));
  document.addEventListener('keydown', esc);
  document.body.appendChild(overlay);
  setTimeout(() => (overlay.querySelector('input, .btn') as HTMLElement | null)?.focus(), 0);
  return { el: overlay, close };
}

const KIND_LABEL = { task: 'Task', habit: 'Habit', commitment: 'Commitment' } as const;

/** One item in the plan: why it's there, tick it off, push it to another day, or edit it. */
export function openItem(app: App, item: PlanItem): void {
  const today = app.today();
  const actions: Child[] = [];
  let s: { close: () => void } | null = null;
  const done = item.status === 'done';
  if (item.blockId) {
    actions.push(h('button', { type: 'button', class: 'btn primary', onClick: () => { s?.close(); app.update((st) => toggleBlock(st, item.blockId!, app.now(), app.tz), done ? 'Marked not done' : `Done — ${item.title}`); } }, done ? 'Mark not done' : 'Mark done'));
  }
  if (item.date === today && item.kind !== 'commitment' && !done && item.refId) {
    actions.push(h('button', { type: 'button', class: 'btn', onClick: () => {
      s?.close();
      const before = app.state;
      app.update((st) => notToday(st, item, app.now(), app.tz), item.kind === 'task' ? `${item.title} moved to tomorrow or later` : `${item.title} skipped today`, before);
    } }, 'Not today'));
  }
  if (item.kind === 'task' && item.refId) {
    const task = app.state.tasks.find((t) => t.id === item.refId);
    if (task) actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { s?.close(); openTask(app, task); } }, 'Edit task'));
  }
  if (item.kind === 'commitment') actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { s?.close(); openRoutine(app); } }, 'Edit commitments'));
  const statusLine = item.status === 'missed' ? 'Didn’t happen — the work has been planned again later.' : item.status === 'preview' ? 'Planned. Later days adjust automatically as things change.' : done ? 'Done.' : '';
  s = sheet(item.title, h('div', { class: 'stack' },
    h('div', { class: `pill k-${item.kind}` }, KIND_LABEL[item.kind]),
    h('p', { class: 'big-time' }, `${relDay(item.date, today, 'long')}, ${fmtDay(item.date, { day: 'numeric', month: 'long' })} · ${fmtTime(item.start, app.tz)}–${fmtTime(item.end, app.tz)}`),
    item.reason && item.kind !== 'commitment' ? h('p', { class: 'why' }, h('strong', null, 'Why here: '), item.reason) : null,
    statusLine ? h('p', { class: 'muted small' }, statusLine) : null,
    h('div', { class: 'actions' }, actions)));
}

/** Edit a task: name, length, priority and deadline. */
export function openTask(app: App, task: Task): void {
  let minutes = task.minutes;
  let priority = task.priority;
  const title = h('input', { class: 'input', id: 'task-title', value: task.title, maxlength: '200', 'aria-label': 'Task' });
  const due = h('input', { class: 'input', id: 'task-due', type: 'date', value: task.due ?? '', 'aria-label': 'Deadline' });
  const lengthRow = h('div');
  const prioRow = h('div');
  const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 360];
  const draw = () => {
    lengthRow.replaceChildren(chips((LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b)).map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'How long'));
    prioRow.replaceChildren(chips(PRIORITIES, priority, (v) => { priority = v; draw(); }, 'Priority'));
  };
  draw();
  const spent = doneMinutes(app.state).get(task.id) ?? 0;
  const s = sheet('Task', h('div', { class: 'stack' },
    title,
    h('span', { class: 'label' }, 'How long'), lengthRow,
    h('span', { class: 'label' }, 'Priority'), prioRow,
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'Deadline (optional)'), due),
    spent ? h('p', { class: 'muted small' }, `${dur(spent)} done so far.`) : null,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => {
        const t = title.value.trim();
        if (!t) return toast('Give the task a name');
        s.close();
        app.update((st) => ({ ...st, tasks: st.tasks.map((x) => (x.id === task.id ? { ...x, title: t.slice(0, 200), minutes, priority, due: due.value || null } : x)) }), 'Saved — your week has been re-planned');
      } }, 'Save'),
      h('button', { type: 'button', class: 'btn', onClick: () => { s.close(); app.update((st) => ({ ...st, tasks: st.tasks.map((x) => (x.id === task.id ? { ...x, done: !x.done, doneAt: x.done ? null : new Date().toISOString() } : x)) }), task.done ? 'Back on your list' : `Done — ${task.title}`); } }, task.done ? 'Not done' : 'Mark done'),
      h('button', { type: 'button', class: 'btn danger', onClick: () => { s.close(); const before = app.state; app.update((st) => ({ ...st, tasks: st.tasks.filter((x) => x.id !== task.id), blocks: st.blocks.filter((b) => !(b.refType === 'task' && b.refId === task.id && b.status !== 'done')) }), `Deleted “${task.title}”`, before); } }, 'Delete'))));
}

// ───────────────────────────── plan (a day) ─────────────────────────────

/** Seven days with how full each is; tap one to see it. */
export function dayStrip(app: App, week: WeekPlan, selected: string, onPick: (date: string) => void): HTMLElement {
  const today = app.today();
  return h('div', { class: 'strip', role: 'tablist', 'aria-label': 'Days' }, week.days.map((d) => {
    const work = d.items.filter((i) => i.kind !== 'commitment').reduce((m, i) => m + minutesOf(i), 0);
    const busy = d.items.filter((i) => i.kind === 'commitment').reduce((m, i) => m + minutesOf(i), 0);
    const fill = d.dayMinutes ? Math.min(1, (work + busy) / d.dayMinutes) : 0;
    return h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(d.date === selected),
      class: `strip-day${d.date === selected ? ' on' : ''}${d.date === today ? ' today' : ''}`,
      'aria-label': `${fmtDay(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}: ${work ? dur(work) : 'nothing'} planned`,
      onClick: () => onPick(d.date),
    },
    h('span', { class: 'sd-name' }, fmtDay(d.date, { weekday: 'narrow' })),
    h('span', { class: 'sd-num' }, fmtDay(d.date, { day: 'numeric' })),
    h('span', { class: 'sd-load', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.round(fill * 100)}%` } })));
  }));
}

/** A day as a timeline: commitments, tasks, habits, and the free time between them. */
export function dayTimeline(app: App, day: DayPlan): HTMLElement {
  const now = app.now();
  const today = app.today();
  const rows: Child[] = [];
  let cursor: number | null = null;
  for (const i of day.items) {
    if (cursor !== null && i.start - cursor >= 30 * 60_000) rows.push(h('li', { class: 'free' }, h('span', { class: 't' }, fmtTime(cursor, app.tz)), h('span', null, `Free · ${dur((i.start - cursor) / 60_000)}`)));
    rows.push(itemRow(app, i, now));
    cursor = Math.max(cursor ?? 0, i.end);
  }
  if (!day.items.length) {
    return h('div', { class: 'empty' }, h('p', null, day.date < today ? 'Nothing was planned this day.' : 'Nothing planned yet.'), day.date >= today ? h('p', { class: 'muted small' }, 'Add a task above and it’ll be fitted in automatically.') : null);
  }
  return h('ol', { class: 'timeline' }, rows);
}

function itemRow(app: App, i: PlanItem, now: number): HTMLElement {
  const isNow = i.start <= now && i.end > now;
  const canTick = !!i.blockId && i.kind !== 'commitment';
  const sub = i.kind === 'commitment' ? `${fmtTime(i.start, app.tz)}–${fmtTime(i.end, app.tz)}` : i.status === 'missed' ? 'Didn’t happen · moved later' : `${dur(minutesOf(i))}${i.reason ? ` · ${i.reason}` : ''}`;
  return h('li', { class: `row k-${i.kind} s-${i.status}${isNow ? ' now' : ''}` },
    h('span', { class: 't' }, fmtTime(i.start, app.tz)),
    h('button', { type: 'button', class: 'card', onClick: () => openItem(app, i), 'aria-label': `${i.title}, ${fmtTime(i.start, app.tz)} to ${fmtTime(i.end, app.tz)}${i.status === 'done' ? ', done' : ''}` },
      h('span', { class: 'card-title' }, i.title),
      h('span', { class: 'card-sub' }, sub)),
    canTick ? checkbox(i.status === 'done', `Mark ${i.title} ${i.status === 'done' ? 'not done' : 'done'}`, () => app.update((s) => toggleBlock(s, i.blockId!, app.now(), app.tz))) : h('span', { class: 'check-space' }));
}

/** "Now" or "Next" at the top of today. */
export function nowCard(app: App, day: DayPlan): HTMLElement | null {
  const now = app.now();
  const next = day.items.find((i) => i.kind !== 'commitment' && i.end > now && i.status !== 'done' && i.status !== 'missed');
  if (!next) return null;
  const live = next.start <= now;
  const progress = live ? Math.min(1, (now - next.start) / (next.end - next.start)) : 0;
  return h('div', { class: `now-card k-${next.kind}` },
    h('div', { class: 'now-top' }, h('span', { class: 'eyebrow' }, live ? 'Now' : `Next · ${fmtTime(next.start, app.tz)}`), h('span', { class: 'muted small' }, live ? `${dur((next.end - now) / 60_000)} left` : `in ${dur((next.start - now) / 60_000)}`)),
    h('div', { class: 'now-title' }, next.title),
    live ? h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(progress * 100)}%` } })) : null,
    next.blockId ? h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => app.update((s) => toggleBlock(s, next.blockId!, app.now(), app.tz), `Done — ${next.title}`) }, 'Done'),
      h('button', { type: 'button', class: 'btn ghost', onClick: () => { const before = app.state; app.update((s) => notToday(s, next, app.now(), app.tz), next.kind === 'task' ? `${next.title} moved to tomorrow or later` : `${next.title} skipped today`, before); } }, 'Not today')) : null);
}

/** When the week can't fit everything: what's short, and one-tap fixes. */
export function overflowNotice(app: App, week: WeekPlan): HTMLElement | null {
  if (!week.overflow.length) return null;
  const p = app.state.prefs;
  const total = week.overflow.reduce((m, o) => m + o.missingMinutes, 0);
  return h('div', { class: 'notice' },
    h('strong', null, `${dur(total)} of tasks won’t fit`),
    h('ul', null, week.overflow.slice(0, 4).map((o) => h('li', null, `${o.title} — ${dur(o.missingMinutes)} short${o.due ? ` before ${fmtDay(o.due, { weekday: 'short' })}` : ' this week'}`))),
    h('div', { class: 'actions' },
      p.maxTaskHours < 8 ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, maxTaskHours: s.prefs.maxTaskHours + 1 } }), `Up to ${p.maxTaskHours + 1}h of tasks a day now`) }, `Allow ${p.maxTaskHours + 1}h a day`) : null,
      p.freeMinutes > 30 ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, freeMinutes: Math.max(30, s.prefs.freeMinutes - 30) } }), 'Keeping a little less free time each day') }, 'Less free time') : null,
      p.restDays.length ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, restDays: [] } }), 'Rest days can be used now') }, 'Use rest days') : null));
}

// ───────────────────────────── tasks ─────────────────────────────

export function tasksView(app: App): HTMLElement {
  const start = thisWeekStart(app);
  const weeks = [app.week(start), app.week(addDays(start, 7))];
  const now = app.now();
  const today = app.today();
  const open = app.state.tasks.filter((t) => !t.done);
  const recentDone = app.state.tasks.filter((t) => t.done && t.doneAt && Date.parse(t.doneAt) > now - 3 * 86400_000);
  const slots = new Map(open.map((t) => [t.id, nextSlotFor(weeks, t.id, now)]));
  const short = new Set(weeks[0]!.overflow.map((o) => o.refId));
  const needs = open.filter((t) => !slots.get(t.id) || short.has(t.id));
  const planned = open.filter((t) => !needs.includes(t)).sort((a, b) => slots.get(a.id)!.start - slots.get(b.id)!.start);
  const done = doneMinutes(app.state);
  const row = (t: Task) => {
    const slot = slots.get(t.id);
    const spent = done.get(t.id) ?? 0;
    const meta: string[] = [dur(t.minutes)];
    if (spent && !t.done) meta.push(`${dur(spent)} done`);
    if (t.due) meta.push(`due ${relDay(t.due, today)}`);
    return h('li', { class: `task${t.done ? ' is-done' : ''}` },
      checkbox(t.done, `Mark ${t.title} ${t.done ? 'not done' : 'done'}`, () => app.update((s) => ({ ...s, tasks: s.tasks.map((x) => (x.id === t.id ? { ...x, done: !x.done, doneAt: x.done ? null : new Date().toISOString() } : x)) }), t.done ? undefined : `Done — ${t.title}`, t.done ? undefined : app.state)),
      h('button', { type: 'button', class: 'task-main', onClick: () => openTask(app, t) },
        h('span', { class: 'task-title' }, t.priority !== 'medium' ? h('span', { class: `prio p-${t.priority}`, title: `${PRIORITY_LABEL[t.priority]} priority` }) : null, t.title),
        h('span', { class: 'task-meta' }, meta.join(' · '))),
      t.done ? null : h('span', { class: `when${slot && !short.has(t.id) ? '' : ' warn'}` }, slot ? `${relDay(slot.date, today)} ${fmtTime(slot.start, app.tz)}` : 'No room yet'));
  };
  if (!open.length && !recentDone.length) {
    return h('div', { class: 'empty' }, h('p', null, 'No tasks yet.'), h('p', { class: 'muted small' }, 'Add one above — say how long it takes and how important it is, and it’s planned for you.'));
  }
  return h('div', { class: 'stack-lg' },
    needs.length ? h('section', null, h('h3', { class: 'section-title warn' }, 'Needs more time'), h('ul', { class: 'tasks' }, needs.map(row)), overflowNotice(app, weeks[0]!)) : null,
    planned.length ? h('section', null, h('h3', { class: 'section-title' }, 'Planned'), h('ul', { class: 'tasks' }, planned.map(row))) : null,
    recentDone.length ? h('section', null, h('h3', { class: 'section-title' }, 'Done'), h('ul', { class: 'tasks' }, recentDone.map(row))) : null);
}

// ───────────────────────────── routine: habits & commitments ─────────────────────────────

function habitForm(app: App, onDone?: () => void): HTMLElement {
  let minutes = 30;
  let freq: 'daily' | 'weekdays' | 'days' | 'times' = 'weekdays';
  let days = [1, 3, 5];
  let times = 3;
  let when: When = 'any';
  const name = h('input', { class: 'input', id: 'habit-name', maxlength: '80', placeholder: 'e.g. Piano practice', 'aria-label': 'Habit' });
  const body = h('div', { class: 'stack' });
  const draw = () => mount(body,
    h('span', { class: 'label' }, 'How long'),
    chips([10, 15, 20, 30, 45, 60, 90].map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'How long'),
    h('span', { class: 'label' }, 'How often'),
    chips([{ value: 'daily', label: 'Every day' }, { value: 'weekdays', label: 'Weekdays' }, { value: 'days', label: 'Pick days' }, { value: 'times', label: 'Times a week' }] as const, freq, (v) => { freq = v; draw(); }, 'How often'),
    freq === 'days' ? chips(DAY_OPTIONS, days, (d) => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; draw(); }, 'Days') : null,
    freq === 'times' ? chips([1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}×` })), times, (v) => { times = v; draw(); }, 'Times a week') : null,
    h('span', { class: 'label' }, 'Best time'),
    chips(WHENS, when, (v) => { when = v; draw(); }, 'Best time'));
  draw();
  const add = () => {
    if (!name.value.trim()) return toast('Name the habit, like Piano practice');
    if (freq === 'days' && !days.length) return toast('Pick at least one day');
    const hb: Habit = {
      id: uid(), name: name.value.trim().slice(0, 80), minutes,
      days: freq === 'daily' ? [0, 1, 2, 3, 4, 5, 6] : freq === 'weekdays' ? [1, 2, 3, 4, 5] : freq === 'days' ? days : [],
      timesPerWeek: freq === 'times' ? times : null, when, createdAt: new Date().toISOString(),
    };
    name.value = '';
    app.update((s) => ({ ...s, habits: [...s.habits, hb] }), `${hb.name} added to your week`);
    onDone?.();
  };
  return h('div', { class: 'form' }, name, body, h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add habit'));
}

function commitmentForm(app: App, onDone?: () => void): HTMLElement {
  let repeat: 'weekly' | 'once' = 'weekly';
  let days = [1, 2, 3, 4, 5];
  const name = h('input', { class: 'input', id: 'commit-name', maxlength: '80', placeholder: 'e.g. School, Football training', 'aria-label': 'Commitment' });
  const from = h('input', { class: 'input', id: 'commit-from', type: 'time', value: '09:00', 'aria-label': 'From' });
  const to = h('input', { class: 'input', id: 'commit-to', type: 'time', value: '10:00', 'aria-label': 'To' });
  const date = h('input', { class: 'input', id: 'commit-date', type: 'date', value: app.today(), min: app.today(), 'aria-label': 'Date' });
  const body = h('div', { class: 'stack' });
  const draw = () => mount(body,
    chips([{ value: 'weekly', label: 'Every week' }, { value: 'once', label: 'Just once' }] as const, repeat, (v) => { repeat = v; draw(); }, 'Repeats'),
    repeat === 'weekly' ? chips(DAY_OPTIONS, days, (d) => { days = days.includes(d) ? days.filter((x) => x !== d) : [...days, d]; draw(); }, 'Days') : date,
    h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'From'), from), h('label', { class: 'field' }, h('span', { class: 'label' }, 'To'), to)));
  draw();
  const add = () => {
    if (!name.value.trim()) return toast('Name it, like School');
    if (!from.value || !to.value || to.value <= from.value) return toast('The end time must be after the start');
    if (repeat === 'weekly' && !days.length) return toast('Pick at least one day');
    if (repeat === 'once' && !date.value) return toast('Pick the date');
    const c: Commitment = { id: uid(), title: name.value.trim().slice(0, 80), from: from.value, to: to.value, days: repeat === 'weekly' ? days : [], date: repeat === 'once' ? date.value : null };
    name.value = '';
    app.update((s) => ({ ...s, commitments: [...s.commitments, c] }), `${c.title} added — nothing will be planned over it`);
    onDone?.();
  };
  return h('div', { class: 'form' }, name, body, h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add commitment'));
}

function presetRow<T>(items: readonly T[], label: (p: T) => string, sub: (p: T) => string, add: (p: T) => void): HTMLElement | null {
  if (!items.length) return null;
  return h('div', { class: 'presets' }, items.map((p) => h('button', { type: 'button', class: 'preset', onClick: () => add(p) }, h('span', { class: 'preset-plus' }, '+'), h('span', null, h('span', { class: 'preset-name' }, label(p)), h('span', { class: 'preset-sub' }, sub(p))))));
}

export function habitSchedule(hb: Habit): string {
  return hb.days.length ? daysLabel(hb.days) : `${hb.timesPerWeek ?? 1}× a week`;
}

export function habitsSection(app: App): HTMLElement {
  const s = app.state;
  const today = app.today();
  const start = thisWeekStart(app);
  const week = app.week(start);
  const unused = HABIT_PRESETS.filter((p) => !s.habits.some((x) => x.name.toLowerCase() === p.name.toLowerCase()));
  const formSlot = h('div');
  return h('section', { class: 'stack' },
    h('div', { class: 'section-head' }, h('h3', { class: 'section-title' }, 'Habits'), h('span', { class: 'muted small' }, 'Planned on the right days, every week')),
    s.habits.length ? h('ul', { class: 'list' }, s.habits.map((hb) => {
      const thisWeek = week.days.flatMap((d) => d.items).filter((i) => i.kind === 'habit' && i.refId === hb.id);
      const doneCount = enumerateDates(start, addDays(start, 6)).filter((d) => d <= today && habitStatusOn(s, hb.id, d) === 'done').length;
      return h('li', null,
        h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, hb.name), h('span', { class: 'list-sub' }, `${dur(hb.minutes)} · ${habitSchedule(hb)}${hb.when !== 'any' ? ` · ${WHEN_LABEL[hb.when].toLowerCase()}` : ''} · ${doneCount} of ${Math.max(doneCount, thisWeek.length)} this week`)),
        iconBtn(`Remove ${hb.name}`, X_ICON, () => { const before = app.state; app.update((x) => ({ ...x, habits: x.habits.filter((y) => y.id !== hb.id), blocks: x.blocks.filter((b) => !(b.refType === 'habit' && b.refId === hb.id && b.status === 'planned')) }), `${hb.name} removed`, before); }));
    })) : null,
    presetRow(unused, (p) => p.name, (p) => `${dur(p.minutes)} · ${habitSchedule(p as Habit)}`, (p) => app.update((x) => ({ ...x, habits: [...x.habits, { ...p, id: uid(), createdAt: new Date().toISOString() }] }), `${p.name} added`)),
    h('details', { class: 'own', onToggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open && !formSlot.firstChild) formSlot.replaceChildren(habitForm(app)); } }, h('summary', null, 'Add your own habit'), formSlot));
}

export function commitmentsSection(app: App): HTMLElement {
  const s = app.state;
  const today = app.today();
  const weekly = s.commitments.filter((c) => !c.date);
  const once = s.commitments.filter((c) => c.date && c.date >= today).sort((a, b) => (a.date! + a.from).localeCompare(b.date! + b.from));
  const unused = COMMITMENT_PRESETS.filter((p) => !s.commitments.some((x) => x.title.toLowerCase() === p.title.toLowerCase()));
  const formSlot = h('div');
  const row = (c: Commitment) => h('li', null,
    h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, c.title), h('span', { class: 'list-sub' }, `${c.date ? `${relDay(c.date, today, 'long')}, ${fmtDay(c.date, { day: 'numeric', month: 'short' })}` : daysLabel(c.days)} · ${c.from}–${c.to}`)),
    iconBtn(`Remove ${c.title}`, X_ICON, () => { const before = app.state; app.update((x) => ({ ...x, commitments: x.commitments.filter((y) => y.id !== c.id) }), `${c.title} removed`, before); }));
  return h('section', { class: 'stack' },
    h('div', { class: 'section-head' }, h('h3', { class: 'section-title' }, 'Fixed commitments'), h('span', { class: 'muted small' }, 'Nothing is planned over these')),
    weekly.length || once.length ? h('ul', { class: 'list' }, weekly.map(row), once.map(row)) : null,
    presetRow(unused, (p) => p.title, (p) => `${daysLabel(p.days)} · ${p.from}–${p.to}`, (p) => app.update((x) => ({ ...x, commitments: [...x.commitments, { ...p, id: uid() }] }), `${p.title} added`)),
    h('details', { class: 'own', onToggle: (e: Event) => { if ((e.target as HTMLDetailsElement).open && !formSlot.firstChild) formSlot.replaceChildren(commitmentForm(app)); } }, h('summary', null, 'Add your own'), formSlot),
    h('p', { class: 'muted small' }, 'Tip: type an appointment with a time in the add box, like “Dentist thu 4pm”.'));
}

export function routineView(app: App): HTMLElement {
  return h('div', { class: 'stack-lg' }, habitsSection(app), commitmentsSection(app));
}

export function openRoutine(app: App): void {
  const body = h('div', { class: 'stack-lg' }, habitsSection(app), commitmentsSection(app));
  sheet('Habits & commitments', body, { wide: true });
}

// ───────────────────────────── preferences ─────────────────────────────

export function preferencesView(app: App, week: WeekPlan): HTMLElement {
  const p = app.state.prefs;
  const set = (patch: Partial<State['prefs']>, msg = 'Saved — your week has been re-planned') => app.update((s) => ({ ...s, prefs: { ...s.prefs, ...patch } }), msg);
  const time = (id: string, label: string, value: string, apply: (v: string) => void) =>
    h('label', { class: 'field' }, h('span', { class: 'label' }, label), h('input', { class: 'input', id, type: 'time', value, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) apply(v); } }));
  const hoursRow = (key: 'weekdayHours' | 'weekendHours', title: string) =>
    h('div', null, h('span', { class: 'label strong' }, title), h('div', { class: 'row2' },
      time(`${key}-start`, 'From', p[key].start, (v) => (v < p[key].end ? set({ [key]: { ...p[key], start: v } }) : toast('Start before the end'))),
      time(`${key}-end`, 'Until', p[key].end, (v) => (v > p[key].start ? set({ [key]: { ...p[key], end: v } }) : toast('End after the start')))));
  const exportIcs = () => {
    const items = week.days.flatMap((d) => d.items).filter((i) => i.kind !== 'commitment' && i.end > app.now() && i.status !== 'done' && i.status !== 'missed');
    if (!items.length) return toast('Nothing left to export this week');
    const url = URL.createObjectURL(new Blob([toIcs(items, app.now())], { type: 'text/calendar' }));
    const a = h('a', { href: url, download: `timetable-${week.start}.ics` });
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    toast('Saved as a calendar file — open it with your calendar app to add the week');
  };
  return h('div', { class: 'stack-lg prefs' },
    h('section', { class: 'stack' }, h('h3', { class: 'section-title' }, 'Working hours'), h('p', { class: 'muted small' }, 'Tasks and habits are only planned inside these hours.'), hoursRow('weekdayHours', 'Weekdays'), hoursRow('weekendHours', 'Weekends')),
    h('section', { class: 'stack' }, h('h3', { class: 'section-title' }, 'How you like to work'),
      h('span', { class: 'label' }, 'Best time for focused work'), chips(WHENS, p.focusWhen, (v) => set({ focusWhen: v })),
      h('span', { class: 'label' }, 'Most task time in one day'), chips([1, 2, 3, 4, 5, 6, 8].map((n) => ({ value: n, label: `${n}h` })), p.maxTaskHours, (v) => set({ maxTaskHours: v })),
      h('span', { class: 'label' }, 'Longest sitting before a break'), chips([30, 45, 60, 90, 120].map((m) => ({ value: m, label: dur(m) })), p.sessionMinutes, (v) => set({ sessionMinutes: v })),
      h('span', { class: 'label' }, 'Break length'), chips([5, 10, 15, 20].map((m) => ({ value: m, label: dur(m) })), p.breakMinutes, (v) => set({ breakMinutes: v })),
      h('span', { class: 'label' }, 'Gap around commitments'), chips([0, 10, 15, 30].map((m) => ({ value: m, label: m ? dur(m) : 'None' })), p.bufferMinutes, (v) => set({ bufferMinutes: v })),
      h('span', { class: 'label' }, 'Free time to keep each day'), chips([0, 30, 60, 90, 120, 180].map((m) => ({ value: m, label: m ? dur(m) : 'None' })), p.freeMinutes, (v) => set({ freeMinutes: v })),
      h('span', { class: 'label' }, 'Rest days (no tasks)'), chips(DAY_OPTIONS, p.restDays, (d) => set({ restDays: p.restDays.includes(d) ? p.restDays.filter((x) => x !== d) : [...p.restDays, d] }))),
    h('section', { class: 'stack' }, h('h3', { class: 'section-title' }, 'Your data'),
      h('p', { class: 'muted small' }, 'Everything is stored in this browser only. Nothing is sent anywhere.'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onClick: exportIcs }, 'Save this week as a calendar file'),
        h('button', { type: 'button', class: 'btn danger', onClick: () => { if (confirm('Erase all tasks, habits, commitments and preferences? This can’t be undone.')) app.update(() => emptyState(), 'Everything erased'); } }, 'Erase everything'))));
}

// ───────────────────────────── onboarding ─────────────────────────────

/** Three quick steps the first time: your hours, your commitments, your habits. */
export function onboarding(app: App, step: number, go: (step: number) => void): HTMLElement {
  const p = app.state.prefs;
  const finish = () => app.update((s) => ({ ...s, onboarded: true }), 'All set — add tasks and they’ll be planned around all of this.');
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, [0, 1, 2].map((i) => h('span', { class: i === step ? 'on' : '' })));
  const nav = (back: boolean, nextLabel: string, next: () => void) => h('div', { class: 'ob-nav' },
    back ? h('button', { type: 'button', class: 'btn ghost', onClick: () => go(step - 1) }, 'Back') : h('button', { type: 'button', class: 'btn ghost', onClick: finish }, 'Skip setup'),
    h('button', { type: 'button', class: 'btn primary', onClick: next }, nextLabel));
  const set = (patch: Partial<State['prefs']>) => app.update((s) => ({ ...s, prefs: { ...s.prefs, ...patch } }));
  if (step === 0) {
    const t = (id: string, value: string, apply: (v: string) => void) => h('input', { class: 'input', id, type: 'time', value, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) apply(v); } });
    return h('div', { class: 'onboard' }, dots,
      h('h2', null, 'When do you work?'),
      h('p', { class: 'muted' }, 'Your planner only fills these hours. You can change them any time.'),
      h('span', { class: 'label strong' }, 'Weekdays'),
      h('div', { class: 'row2' }, t('ob-wd-start', p.weekdayHours.start, (v) => set({ weekdayHours: { ...p.weekdayHours, start: v } })), t('ob-wd-end', p.weekdayHours.end, (v) => set({ weekdayHours: { ...p.weekdayHours, end: v } }))),
      h('span', { class: 'label strong' }, 'Weekends'),
      h('div', { class: 'row2' }, t('ob-we-start', p.weekendHours.start, (v) => set({ weekendHours: { ...p.weekendHours, start: v } })), t('ob-we-end', p.weekendHours.end, (v) => set({ weekendHours: { ...p.weekendHours, end: v } }))),
      h('span', { class: 'label strong' }, 'You focus best in the'),
      chips(WHENS, p.focusWhen, (v) => set({ focusWhen: v })),
      nav(false, 'Next', () => go(1)));
  }
  if (step === 1) {
    return h('div', { class: 'onboard' }, dots,
      h('h2', null, 'What’s already fixed?'),
      h('p', { class: 'muted' }, 'School, work, clubs — anything with a set time. Nothing will be planned over these.'),
      commitmentsSection(app),
      nav(true, 'Next', () => go(2)));
  }
  return h('div', { class: 'onboard' }, dots,
    h('h2', null, 'Any habits?'),
    h('p', { class: 'muted' }, 'Things you do regularly, like piano practice or exercise. They’re planned on the right days.'),
    habitsSection(app),
    nav(true, 'Finish', finish));
}


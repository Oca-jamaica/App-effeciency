/** Shared pieces: sheets, the day timeline, item details, notes and logging time. */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { checkbox, chips, h, svg, toast, type Child } from '../dom.ts';
import type { RefType } from '../model.ts';
import {
  dismissMissed, logSession, makeUp, markDone, markNotDone, minutesOf, moveTask, notToday, type DayPlan, type Marker, type PlanItem,
} from '../plan.ts';
import { dur, fmtDay, fmtTime, relDay, type App } from './core.ts';

export const X_ICON = 'M4 4l8 8M12 4l-8 8';
export const iconBtn = (label: string, path: string, onClick: () => void, extra = '') =>
  h('button', { type: 'button', class: `icon-btn ${extra}`, 'aria-label': label, title: label, onClick }, svg(path, 14));

export const KIND_LABEL: Record<PlanItem['kind'], string> = { task: 'Task', homework: 'Homework', habit: 'Habit', goal: 'Goal', watch: 'To watch', commitment: 'Commitment' };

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
  setTimeout(() => (overlay.querySelector('input:not([type=checkbox]), textarea, .btn') as HTMLElement | null)?.focus(), 0);
  return { el: overlay, close };
}

export function section(title: string, hint: string | null, ...children: Child[]): HTMLElement {
  return h('section', { class: 'stack' }, h('div', { class: 'section-head' }, h('h3', { class: 'section-title' }, title), hint ? h('span', { class: 'muted small' }, hint) : null), ...children);
}

/** A list of preset buttons ("+ School  Weekdays 8:30–15:30"). */
export function presets<T>(items: readonly T[], label: (p: T) => string, sub: (p: T) => string, add: (p: T) => void): HTMLElement | null {
  if (!items.length) return null;
  return h('div', { class: 'presets' }, items.map((p) => h('button', { type: 'button', class: 'preset', onClick: () => add(p) }, h('span', { class: 'preset-plus' }, '+'), h('span', null, h('span', { class: 'preset-name' }, label(p)), h('span', { class: 'preset-sub' }, sub(p))))));
}

/** Options for "which day": today, tomorrow and the days after. */
export function dayOptions(today: string, count = 13): { value: string; label: string }[] {
  return Array.from({ length: count + 1 }, (_, n) => addDays(today, n)).map((d) => ({ value: d, label: n(d) }));
  function n(d: string) {
    return d === today ? 'Today' : d === addDays(today, 1) ? 'Tomorrow' : fmtDay(d, { weekday: 'long', day: 'numeric', month: 'short' });
  }
}

export function select(id: string, label: string, options: { value: string; label: string }[], value: string, onChange: (v: string) => void): HTMLSelectElement {
  const s = h('select', { class: 'input', id, 'aria-label': label, onChange: (e: Event) => onChange((e.target as HTMLSelectElement).value) }, options.map((o) => h('option', { value: o.value }, o.label)));
  s.value = value;
  return s;
}

// ───────────────────────────── notes & logging time ─────────────────────────────

const MINUTE_CHOICES = [10, 15, 20, 30, 45, 60, 75, 90, 120, 150, 180];

/** "How did it go?" — real time spent and notes (what you studied, the weights you did…). */
export function noteFields(initialMinutes: number, initialNote = '', placeholder = 'Notes — what you did, how it went…'): { el: HTMLElement; minutes: () => number; note: () => string } {
  let minutes = Math.max(0, Math.round(initialMinutes));
  const row = h('div');
  const choices = () => [...new Set([...MINUTE_CHOICES, minutes])].filter((m) => m > 0).sort((a, b) => a - b);
  const draw = () => row.replaceChildren(chips(choices().map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'Time spent'));
  draw();
  const note = h('textarea', { class: 'input', id: 'log-note', rows: '3', maxlength: '4000', placeholder, 'aria-label': 'Notes' });
  note.value = initialNote;
  return { el: h('div', { class: 'stack' }, h('span', { class: 'label' }, 'Time spent'), row, note), minutes: () => minutes, note: () => note.value };
}

const NOTE_HINTS: Record<RefType, string> = {
  task: 'Notes — what you got done…',
  habit: 'Notes — e.g. weights and reps, what you practised, what you focused on…',
  goal: 'Notes — what you studied or worked on…',
  watch: 'Notes — what you took from it…',
};

/** Adds or changes the note on something already done. */
export function openNote(app: App, logId: string): void {
  const log = app.state.logs.find((l) => l.id === logId);
  if (!log) return;
  const f = noteFields(log.minutes, log.note, NOTE_HINTS[log.refType]);
  const s = sheet('How did it go?', h('div', { class: 'stack' }, f.el,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onClick: () => {
      s.close();
      app.update((st) => ({ ...st, logs: st.logs.map((l) => (l.id === logId ? { ...l, minutes: f.minutes(), note: f.note().trim() } : l)) }), 'Saved');
    } }, 'Save'))));
}

/** Logs time spent outside the plan for a habit, goal or task — an extra session, a match, a study hour. */
export function openLogSession(app: App, refType: RefType, refId: string, title: string, defaultMinutes: number): void {
  const today = app.today();
  let date = today;
  const f = noteFields(defaultMinutes, '', NOTE_HINTS[refType]);
  const days = Array.from({ length: 8 }, (_, i) => addDays(today, -i)).map((d) => ({ value: d, label: d === today ? 'Today' : d === addDays(today, -1) ? 'Yesterday' : fmtDay(d, { weekday: 'short', day: 'numeric' }) }));
  const s = sheet(`Log time · ${title}`, h('div', { class: 'stack' },
    h('span', { class: 'label' }, 'When'), select('log-date', 'When', days, date, (v) => { date = v; }),
    f.el,
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onClick: () => {
      s.close();
      app.update((st) => logSession(st, { refType, refId, date, minutes: f.minutes(), note: f.note() }, app.now(), app.tz), `${dur(f.minutes())} logged for ${title}`);
    } }, 'Save'))));
}

/** Marks a planned slot done, offering a note straight after. */
export function doneWithNoteOffer(app: App, item: Pick<PlanItem, 'blockId' | 'title'>): void {
  if (!item.blockId) return;
  app.update((st) => markDone(st, item.blockId!, app.now(), app.tz));
  const log = app.state.logs.find((l) => l.blockId === item.blockId);
  toast(`Done — ${item.title}`, log ? { label: 'Add a note', run: () => openNote(app, log.id) } : undefined);
}

// ───────────────────────────── the day ─────────────────────────────

/** Tests, milestones, deadlines and holidays on a day. */
export function markerChips(markers: readonly Marker[]): HTMLElement | null {
  if (!markers.length) return null;
  const label = { holiday: 'Holiday', test: 'Test', milestone: 'Milestone', due: 'Due' } as const;
  return h('div', { class: 'markers' }, markers.map((m) => h('span', { class: `marker m-${m.kind}` }, h('strong', null, label[m.kind]), ` ${m.title}`)));
}

/** Seven days with how full each is; tap one to see it. */
export function dayStrip(app: App, days: readonly DayPlan[], selected: string, onPick: (date: string) => void): HTMLElement {
  const today = app.today();
  return h('div', { class: 'strip', role: 'tablist', 'aria-label': 'Days' }, days.map((d) => {
    const used = d.items.reduce((m, i) => m + minutesOf(i), 0);
    const fill = d.dayMinutes ? Math.min(1, used / d.dayMinutes) : 0;
    const flag = d.markers.some((m) => m.kind === 'test' || m.kind === 'milestone');
    return h('button', {
      type: 'button', role: 'tab', 'aria-selected': String(d.date === selected),
      class: `strip-day${d.date === selected ? ' on' : ''}${d.date === today ? ' today' : ''}${d.holiday ? ' holiday' : ''}`,
      'aria-label': `${fmtDay(d.date, { weekday: 'long', day: 'numeric', month: 'long' })}${d.holiday ? ', holiday' : ''}${flag ? ', test or milestone' : ''}`,
      onClick: () => onPick(d.date),
    },
    h('span', { class: 'sd-name' }, fmtDay(d.date, { weekday: 'narrow' })),
    h('span', { class: 'sd-num' }, fmtDay(d.date, { day: 'numeric' }), flag ? h('span', { class: 'sd-flag', 'aria-hidden': 'true' }) : null),
    h('span', { class: 'sd-load', 'aria-hidden': 'true' }, h('span', { style: { width: `${Math.round(fill * 100)}%` } })));
  }));
}

/** A day as a timeline: commitments, what's planned, and the free time between. */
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
    return h('div', { class: 'empty' }, h('p', null, day.date < today ? 'Nothing was planned this day.' : day.holiday ? 'A free day.' : 'Nothing planned yet.'), day.date >= today ? h('p', { class: 'muted small' }, 'Add something above and it’s fitted in for you.') : null);
  }
  return h('ol', { class: 'timeline' }, rows);
}

function itemRow(app: App, i: PlanItem, now: number): HTMLElement {
  const isNow = i.start <= now && i.end > now && i.status !== 'done';
  const canTick = !!i.blockId && i.kind !== 'commitment';
  const log = i.blockId ? app.state.logs.find((l) => l.blockId === i.blockId) : undefined;
  const sub = i.kind === 'commitment' ? `${fmtTime(i.start, app.tz)}–${fmtTime(i.end, app.tz)}`
    : i.status === 'missed' ? 'Missed · rescheduled'
    : log?.note ? `Done · ${log.note}`
    : `${dur(minutesOf(i))}${i.reason ? ` · ${i.reason}` : ''}`;
  return h('li', { class: `row k-${i.kind} s-${i.status}${isNow ? ' now' : ''}` },
    h('span', { class: 't' }, fmtTime(i.start, app.tz)),
    h('button', { type: 'button', class: 'card', onClick: () => openItem(app, i), 'aria-label': `${i.title}, ${fmtTime(i.start, app.tz)} to ${fmtTime(i.end, app.tz)}${i.status === 'done' ? ', done' : ''}` },
      h('span', { class: 'card-title' }, i.fixed && i.kind !== 'commitment' ? svg('M8 2.5v5l3 2', 11) : null, i.title),
      h('span', { class: 'card-sub' }, sub)),
    canTick ? checkbox(i.status === 'done', `Mark ${i.title} ${i.status === 'done' ? 'not done' : 'done'}`, () => (i.status === 'done' ? app.update((s) => markNotDone(s, i.blockId!, app.now(), app.tz)) : doneWithNoteOffer(app, i))) : h('span', { class: 'check-space' }));
}

/** One item: why it's there, done (with notes), not today, move it, make it up. */
export function openItem(app: App, item: PlanItem): void {
  const today = app.today();
  let s: { close: () => void } | null = null;
  const close = () => s?.close();
  const done = item.status === 'done';
  const log = item.blockId ? app.state.logs.find((l) => l.blockId === item.blockId) : undefined;
  const body: Child[] = [
    h('div', { class: `pill k-${item.kind}` }, KIND_LABEL[item.kind], item.fixed && item.kind !== 'commitment' ? ' · set time' : ''),
    h('p', { class: 'big-time' }, `${relDay(item.date, today, 'long')}, ${fmtDay(item.date, { day: 'numeric', month: 'long' })} · ${fmtTime(item.start, app.tz)}–${fmtTime(item.end, app.tz)}`),
    item.reason && item.kind !== 'commitment' && !done ? h('p', { class: 'why' }, h('strong', null, 'Why here: '), item.reason) : null,
  ];
  const actions: Child[] = [];
  if (item.blockId && !done && item.date <= today) {
    // Done, with how it went.
    const f = noteFields(minutesOf(item), '', NOTE_HINTS[item.refType ?? 'task']);
    body.push(h('div', { class: 'done-box' }, h('span', { class: 'label strong' }, item.status === 'missed' ? 'Did it after all?' : 'How did it go?'), f.el,
      h('button', { type: 'button', class: 'btn primary', onClick: () => { close(); app.update((st) => markDone(st, item.blockId!, app.now(), app.tz, { minutes: f.minutes(), note: f.note() }), `Done — ${item.title}`); } }, 'Mark done')));
  }
  if (done && log) {
    body.push(h('div', { class: 'done-box' }, h('span', { class: 'label strong' }, `Done · ${dur(log.minutes)}`), log.note ? h('p', { class: 'note' }, log.note) : h('p', { class: 'muted small' }, 'No notes.')));
    actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { close(); openNote(app, log.id); } }, log.note ? 'Edit notes' : 'Add notes'));
    actions.push(h('button', { type: 'button', class: 'btn ghost', onClick: () => { close(); app.update((st) => markNotDone(st, item.blockId!, app.now(), app.tz), 'Marked not done'); } }, 'Mark not done'));
  }
  if (item.status === 'missed' && item.blockId) {
    const canMakeUp = item.refType === 'habit' && app.state.habits.find((x) => x.id === item.refId)?.freq === 'days';
    body.push(h('p', { class: 'muted small' }, canMakeUp ? 'Missed. You can make it up at the next free time, or let it go.' : item.refType === 'habit' ? 'Missed — another session is planned this week.' : 'Missed — its time has been planned again at the next free slot.'));
    if (canMakeUp) actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { close(); app.update((st) => makeUp(st, item.blockId!, app.now(), app.tz), 'A make-up session has been planned'); } }, 'Make it up'));
  }
  if (item.date === today && item.kind !== 'commitment' && !done && item.status !== 'missed' && item.refId) {
    actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { close(); const before = app.state; app.update((st) => notToday(st, item, app.now(), app.tz), item.refType === 'task' ? `${item.title} moved to tomorrow or later` : `${item.title} skipped today`, before); } }, 'Not today'));
  }
  if (item.refType === 'task' && item.refId && !done) {
    const id = item.refId;
    actions.push(h('button', { type: 'button', class: 'btn', onClick: () => { close(); openMove(app, id); } }, 'Move to…'));
    actions.push(h('button', { type: 'button', class: 'btn ghost', onClick: async () => { close(); const t = app.state.tasks.find((x) => x.id === id); if (t) (await import('./lists.ts')).openTask(app, t); } }, 'Edit'));
  }
  if (item.refType === 'habit' && item.refId) {
    const id = item.refId;
    actions.push(h('button', { type: 'button', class: 'btn ghost', onClick: async () => { close(); const hb = app.state.habits.find((x) => x.id === id); if (hb) (await import('./progress-views.ts')).openHabit(app, hb); } }, 'Habit progress'));
  }
  if (item.refType === 'goal' && item.refId) {
    const id = item.refId;
    actions.push(h('button', { type: 'button', class: 'btn ghost', onClick: async () => { close(); const g = app.state.goals.find((x) => x.id === id); if (g) (await import('./progress-views.ts')).openGoal(app, g); } }, 'Goal progress'));
  }
  if (item.kind === 'commitment') body.push(h('p', { class: 'muted small' }, 'A fixed commitment. Change these in Settings.'));
  if (item.status === 'preview') body.push(h('p', { class: 'muted small' }, 'Planned. Later days adjust automatically as things change.'));
  s = sheet(item.title, h('div', { class: 'stack' }, body, actions.length ? h('div', { class: 'actions' }, actions) : null));
}

/** Choose the day (and optionally the time) for a task. */
export function openMove(app: App, taskId: string): void {
  const task = app.state.tasks.find((t) => t.id === taskId);
  if (!task) return;
  const today = app.today();
  let day = task.day && task.day >= today ? task.day : today;
  const time = h('input', { class: 'input', id: 'move-time', type: 'time', value: task.at ?? '', 'aria-label': 'Time (optional)' });
  const s = sheet(`Move · ${task.title}`, h('div', { class: 'stack' },
    h('span', { class: 'label' }, 'Day'), select('move-day', 'Day', dayOptions(today), day, (v) => { day = v; }),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'At a set time (optional)'), time),
    h('p', { class: 'muted small' }, 'Leave the time empty and it’s fitted in on that day.'),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => { s.close(); app.update((st) => moveTask(st, taskId, day, time.value || null, app.now(), app.tz), `${task.title} moved to ${relDay(day, today, 'long')}${time.value ? ` at ${time.value}` : ''}`); } }, 'Move'),
      task.day ? h('button', { type: 'button', class: 'btn ghost', onClick: () => { s.close(); app.update((st) => moveTask(st, taskId, null, null, app.now(), app.tz), `${task.title} can go on any day again`); } }, 'Any day') : null)));
}

/** Things missed recently, and what's happened to them. */
export function missedCard(app: App): HTMLElement | null {
  const today = app.today();
  const missed = app.state.blocks.filter((b) => b.status === 'missed' && !b.handled && b.refType && b.date >= addDays(today, -2) && b.kind !== 'break')
    .filter((b) => !(b.refType === 'task' && app.state.tasks.find((t) => t.id === b.refId)?.done));
  if (!missed.length) return null;
  return h('div', { class: 'missed-card' },
    h('div', { class: 'missed-head' }, h('strong', null, `Missed ${missed.length === 1 ? 'one thing' : `${missed.length} things`}`), h('span', { class: 'muted small' }, 'No problem — here’s what happens next.')),
    h('ul', null, missed.map((b) => {
      const canMakeUp = b.refType === 'habit' && app.state.habits.find((x) => x.id === b.refId)?.freq === 'days';
      const next = canMakeUp ? 'make it up, or let it go' : b.refType === 'habit' ? 'another session is planned this week' : 'rescheduled to the next free time';
      return h('li', null,
        h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, b.title), h('span', { class: 'list-sub' }, `${relDay(b.date, today)} ${fmtTime(b.start, app.tz)} · ${next}`)),
        canMakeUp ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((st) => makeUp(st, b.id, app.now(), app.tz), 'Make-up session planned') }, 'Make up') : null,
        h('button', { type: 'button', class: 'btn small ghost', onClick: () => app.update((st) => dismissMissed(st, b.id)) }, canMakeUp ? 'Let go' : 'OK'));
    })));
}


/** The lists: tasks, homework and videos to watch — each with when it's planned. */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { checkbox, chips, h, svg, toast } from '../dom.ts';
import { PRIORITY_LABEL, SUBJECTS, uid, type Task, type Watch } from '../model.ts';
import { completeTask, loggedMinutes, nextSlotFor, type WeekPlan } from '../plan.ts';
import { historyOf } from '../progress.ts';
import { dur, fmtDay, fmtTime, relDay, relDayLower, thisWeekStart, type App } from './core.ts';
import { X_ICON, dayOptions, iconBtn, noteFields, openMove, openNote, section, select, sheet } from './kit.ts';

const PRIORITIES = (['low', 'medium', 'high'] as const).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }));
const LENGTHS = [15, 30, 45, 60, 90, 120, 180, 240, 360];

function weeks(app: App): WeekPlan[] {
  const start = thisWeekStart(app);
  return [app.week(start), app.week(addDays(start, 7))];
}

/** Tick a task off from a list: done now, with a note offered straight after. */
function tickTask(app: App, t: Task): void {
  if (t.done) return app.update((s) => completeTask(s, t.id, app.now(), app.tz), `${t.title} is back on your list`);
  const before = app.state;
  app.update((s) => completeTask(s, t.id, app.now(), app.tz));
  const log = app.state.logs.find((l) => l.blockId === `complete:${t.id}`);
  toast(`Done — ${t.title}`, log ? { label: 'Add a note', run: () => openNote(app, log.id) } : () => app.update(() => before));
}

function taskRow(app: App, t: Task, ws: WeekPlan[], short: Set<string>): HTMLElement {
  const now = app.now();
  const today = app.today();
  const slot = t.done ? null : nextSlotFor(ws, 'task', t.id, now);
  const spent = loggedMinutes(app.state, 'task', t.id);
  const note = t.done ? historyOf(app.state, 'task', t.id).find((l) => l.note)?.note : undefined;
  const meta: string[] = [dur(t.minutes)];
  if (t.kind === 'homework' && t.subject) meta.unshift(t.subject);
  if (spent && !t.done) meta.push(`${dur(spent)} done`);
  if (t.day) meta.push(`${t.day === today || t.day === addDays(today, 1) ? relDayLower(t.day, today) : `on ${relDay(t.day, today)}`}${t.at ? ` at ${t.at}` : ''}`);
  if (t.due) meta.push(`due ${relDayLower(t.due, today)}`);
  if (note) meta.push(`“${note}”`);
  const late = !t.done && t.due && t.due < today;
  return h('li', { class: `task${t.done ? ' is-done' : ''}` },
    checkbox(t.done, `Mark ${t.title} ${t.done ? 'not done' : 'done'}`, () => tickTask(app, t)),
    h('button', { type: 'button', class: 'task-main', onClick: () => openTask(app, t) },
      h('span', { class: 'task-title' }, t.priority !== 'medium' ? h('span', { class: `prio p-${t.priority}`, title: `${PRIORITY_LABEL[t.priority]} priority` }) : null, t.title),
      h('span', { class: 'task-meta' }, meta.join(' · '))),
    t.done ? null : h('span', { class: `when${slot && !short.has(t.id) ? '' : ' warn'}${late ? ' late' : ''}` }, slot ? `${relDay(slot.date, today)} ${fmtTime(slot.start, app.tz)}` : 'No room yet'));
}

function overflowFor(app: App, ws: WeekPlan[]): Set<string> {
  return new Set(ws[0]!.overflow.map((o) => o.refId));
}

export function tasksView(app: App): HTMLElement {
  const ws = weeks(app);
  const short = overflowFor(app, ws);
  const now = app.now();
  const open = app.state.tasks.filter((t) => !t.done && t.kind !== 'homework');
  const recent = app.state.tasks.filter((t) => t.done && t.kind !== 'homework' && t.doneAt && Date.parse(t.doneAt) > now - 3 * 86400_000);
  if (!open.length && !recent.length) return h('div', { class: 'empty' }, h('p', null, 'No tasks yet.'), h('p', { class: 'muted small' }, 'Add one above — how long it takes, how important it is, and a deadline or a day if you like.'));
  const slotOf = (t: Task) => nextSlotFor(ws, 'task', t.id, now)?.start ?? Infinity;
  const needs = open.filter((t) => slotOf(t) === Infinity || short.has(t.id));
  const planned = open.filter((t) => !needs.includes(t)).sort((a, b) => slotOf(a) - slotOf(b));
  return h('div', { class: 'stack-lg' },
    needs.length ? section('Needs more time', null, h('ul', { class: 'tasks' }, needs.map((t) => taskRow(app, t, ws, short))), h('p', { class: 'muted small' }, 'Your week is full. Allow more time per day in Settings, move a deadline, or give it a day.')) : null,
    planned.length ? section('Planned', null, h('ul', { class: 'tasks' }, planned.map((t) => taskRow(app, t, ws, short)))) : null,
    recent.length ? section('Done', null, h('ul', { class: 'tasks' }, recent.map((t) => taskRow(app, t, ws, short)))) : null);
}

export function homeworkView(app: App): HTMLElement {
  const ws = weeks(app);
  const short = overflowFor(app, ws);
  const today = app.today();
  const now = app.now();
  const all = app.state.tasks.filter((t) => t.kind === 'homework');
  const open = all.filter((t) => !t.done).sort((a, b) => (a.due ?? '9999').localeCompare(b.due ?? '9999'));
  const recent = all.filter((t) => t.done && t.doneAt && Date.parse(t.doneAt) > now - 5 * 86400_000);
  const groups: [string, Task[]][] = [
    ['Overdue', open.filter((t) => t.due && t.due < today)],
    ['Due today', open.filter((t) => t.due === today)],
    ['Due tomorrow', open.filter((t) => t.due === addDays(today, 1))],
    ['This week', open.filter((t) => t.due && t.due > addDays(today, 1) && t.due <= addDays(today, 7))],
    ['Later', open.filter((t) => !t.due || t.due > addDays(today, 7))],
  ];
  return h('div', { class: 'stack-lg' },
    homeworkForm(app),
    open.length ? null : h('p', { class: 'empty' }, all.length ? 'All homework done. Nice.' : 'No homework yet. Add it above with when it’s due — it’s planned before then.'),
    groups.filter(([, list]) => list.length).map(([title, list]) => section(title, null, h('ul', { class: 'tasks' }, list.map((t) => taskRow(app, t, ws, short))))),
    recent.length ? section('Done', null, h('ul', { class: 'tasks' }, recent.map((t) => taskRow(app, t, ws, short)))) : null);
}

function homeworkForm(app: App): HTMLElement {
  const today = app.today();
  const used = [...new Set(app.state.tasks.filter((t) => t.subject).map((t) => t.subject!))];
  const subjects = [...new Set([...used, ...SUBJECTS])].slice(0, 12);
  let subject = used[0] ?? '';
  let minutes = 30;
  let due = addDays(today, 1);
  const title = h('input', { class: 'input', id: 'hw-title', maxlength: '200', placeholder: 'What’s the homework?', 'aria-label': 'Homework' });
  const subjRow = h('div');
  const lenRow = h('div');
  const draw = () => {
    subjRow.replaceChildren(chips(subjects.map((s) => ({ value: s, label: s })), subject, (v) => { subject = subject === v ? '' : v; draw(); }, 'Subject'));
    lenRow.replaceChildren(chips([15, 20, 30, 45, 60, 90, 120].map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'How long'));
  };
  draw();
  const add = () => {
    const t = title.value.trim();
    if (!t) return toast('What’s the homework?');
    const task: Task = { id: uid(), title: t.slice(0, 200), kind: 'homework', subject: subject || null, habitId: null, minutes, priority: 'medium', due, day: null, at: null, notBefore: null, done: false, doneAt: null, createdAt: new Date().toISOString() };
    title.value = '';
    app.update((s) => ({ ...s, tasks: [...s.tasks, task] }));
    const slot = nextSlotFor(weeks(app), 'task', task.id, app.now());
    toast(slot ? `Planned for ${relDayLower(slot.date, today)} at ${fmtTime(slot.start, app.tz)}` : 'Added — there isn’t room before it’s due. It’s at the top of your list.');
  };
  title.addEventListener('keydown', (e) => { if (e.key === 'Enter') add(); });
  return h('details', { class: 'own card-form', open: !app.state.tasks.some((t) => t.kind === 'homework') },
    h('summary', null, 'Add homework'),
    h('div', { class: 'form' }, title,
      h('span', { class: 'label' }, 'Subject'), subjRow,
      h('span', { class: 'label' }, 'How long it’ll take'), lenRow,
      h('span', { class: 'label' }, 'Due'), select('hw-due', 'Due', dayOptions(today).slice(0, 10), due, (v) => { due = v; }),
      h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add homework')));
}

/** Edit a task or piece of homework: name, length, priority, deadline, and a set day/time. */
export function openTask(app: App, task: Task): void {
  let minutes = task.minutes;
  let priority = task.priority;
  const title = h('input', { class: 'input', id: 'task-title', value: task.title, maxlength: '200', 'aria-label': 'Name' });
  const subject = h('input', { class: 'input', id: 'task-subject', value: task.subject ?? '', maxlength: '40', placeholder: 'Subject', 'aria-label': 'Subject' });
  const due = h('input', { class: 'input', id: 'task-due', type: 'date', value: task.due ?? '', 'aria-label': 'Deadline' });
  const day = h('input', { class: 'input', id: 'task-day', type: 'date', value: task.day ?? '', 'aria-label': 'Do it on' });
  const at = h('input', { class: 'input', id: 'task-at', type: 'time', value: task.at ?? '', 'aria-label': 'At' });
  const lengthRow = h('div');
  const prioRow = h('div');
  const draw = () => {
    lengthRow.replaceChildren(chips((LENGTHS.includes(minutes) ? LENGTHS : [...LENGTHS, minutes].sort((a, b) => a - b)).map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'How long'));
    prioRow.replaceChildren(chips(PRIORITIES, priority, (v) => { priority = v; draw(); }, 'Priority'));
  };
  draw();
  const history = historyOf(app.state, 'task', task.id);
  const s = sheet(task.kind === 'homework' ? 'Homework' : task.kind === 'makeup' ? 'Make-up session' : 'Task', h('div', { class: 'stack' },
    title,
    task.kind === 'homework' ? subject : null,
    h('span', { class: 'label' }, 'How long'), lengthRow,
    h('span', { class: 'label' }, 'Priority'), prioRow,
    h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'Deadline'), due), h('label', { class: 'field' }, h('span', { class: 'label' }, 'Do it on (optional)'), day)),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'At a set time (optional, needs a day)'), at),
    history.length ? h('div', { class: 'stack' }, h('span', { class: 'label strong' }, 'Done so far'), h('ul', { class: 'history' }, history.map((l) => h('li', null, h('span', { class: 'h-date' }, fmtDay(l.date)), h('span', { class: 'h-min' }, dur(l.minutes)), h('button', { type: 'button', class: 'h-note', onClick: () => { s.close(); openNote(app, l.id); } }, l.note || 'Add a note'))))) : null,
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => {
        const t = title.value.trim();
        if (!t) return toast('Give it a name');
        if (at.value && !day.value) return toast('Pick a day for the set time');
        s.close();
        app.update((st) => ({ ...st, tasks: st.tasks.map((x) => (x.id === task.id ? { ...x, title: t.slice(0, 200), subject: task.kind === 'homework' ? subject.value.trim() || null : x.subject, minutes, priority, due: due.value || null, day: day.value || null, at: day.value ? at.value || null : null, notBefore: day.value ? null : x.notBefore } : x)) }), 'Saved — your week has been re-planned');
      } }, 'Save'),
      h('button', { type: 'button', class: 'btn', onClick: () => { s.close(); tickTask(app, task); } }, task.done ? 'Not done' : 'Mark done'),
      task.done ? null : h('button', { type: 'button', class: 'btn', onClick: () => { s.close(); openMove(app, task.id); } }, 'Move to…'),
      h('button', { type: 'button', class: 'btn danger', onClick: () => { s.close(); const before = app.state; app.update((st) => ({ ...st, tasks: st.tasks.filter((x) => x.id !== task.id), blocks: st.blocks.filter((b) => !(b.refType === 'task' && b.refId === task.id && b.status !== 'done')) }), `Deleted “${task.title}”`, before); } }, 'Delete'))));
}

// ───────────────────────────── to watch ─────────────────────────────

export function watchView(app: App): HTMLElement {
  const ws = weeks(app);
  const now = app.now();
  const today = app.today();
  const open = app.state.watch.filter((w) => !w.watched).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const watched = app.state.watch.filter((w) => w.watched).sort((a, b) => (b.watchedAt ?? '').localeCompare(a.watchedAt ?? '')).slice(0, 12);
  const row = (w: Watch) => {
    const slot = !w.watched && w.plan ? nextSlotFor(ws, 'watch', w.id, now) : null;
    const note = historyOf(app.state, 'watch', w.id).find((l) => l.note)?.note;
    return h('li', { class: `task${w.watched ? ' is-done' : ''}` },
      checkbox(w.watched, `Mark ${w.title} ${w.watched ? 'not watched' : 'watched'}`, () => toggleWatched(app, w)),
      h('div', { class: 'task-main' },
        h('span', { class: 'task-title' }, w.title),
        h('span', { class: 'task-meta' }, [dur(w.minutes), w.plan && !w.watched ? (slot ? `planned ${relDayLower(slot.date, today)} ${fmtTime(slot.start, app.tz)}` : 'no free slot yet') : null, note ? `“${note}”` : null].filter(Boolean).join(' · '))),
      w.url ? h('a', { class: 'icon-btn', href: w.url, target: '_blank', rel: 'noopener noreferrer', 'aria-label': `Open ${w.title}`, title: 'Open video' }, svg('M6 3h7v7M13 3 6.5 9.5M11 9.5V13H3V5h3.5', 14)) : null,
      w.watched ? null : h('button', { type: 'button', class: `chip small${w.plan ? ' on' : ''}`, 'aria-pressed': String(w.plan), title: 'Give it time in your week', onClick: () => app.update((s) => ({ ...s, watch: s.watch.map((x) => (x.id === w.id ? { ...x, plan: !x.plan } : x)) }), w.plan ? 'No longer planned' : 'It’ll get a slot in a free evening') }, w.plan ? 'Planned' : 'Plan it'),
      iconBtn(`Remove ${w.title}`, X_ICON, () => { const before = app.state; app.update((s) => ({ ...s, watch: s.watch.filter((x) => x.id !== w.id), blocks: s.blocks.filter((b) => !(b.refType === 'watch' && b.refId === w.id && b.status === 'planned')) }), 'Removed', before); }));
  };
  return h('div', { class: 'stack-lg' },
    watchForm(app),
    open.length ? section('To watch', `${dur(open.reduce((m, w) => m + w.minutes, 0))} in total`, h('ul', { class: 'tasks' }, open.map(row))) : h('p', { class: 'empty' }, 'Nothing saved yet. Paste a link above, or right-click a video page → “Add to To watch”.'),
    watched.length ? section('Watched', null, h('ul', { class: 'tasks' }, watched.map(row))) : null);
}

function toggleWatched(app: App, w: Watch): void {
  if (w.watched) return app.update((s) => ({ ...s, watch: s.watch.map((x) => (x.id === w.id ? { ...x, watched: false, watchedAt: null } : x)), logs: s.logs.filter((l) => !(l.refType === 'watch' && l.refId === w.id && l.blockId === `complete:${w.id}`)) }));
  const f = noteFields(w.minutes, '', 'Notes — what you took from it…');
  const s = sheet(`Watched · ${w.title}`, h('div', { class: 'stack' }, f.el, h('div', { class: 'actions' },
    h('button', { type: 'button', class: 'btn primary', onClick: () => {
      s.close();
      const at = new Date().toISOString();
      app.update((st) => ({ ...st, watch: st.watch.map((x) => (x.id === w.id ? { ...x, watched: true, watchedAt: at } : x)), logs: [...st.logs, { id: uid(), refType: 'watch', refId: w.id, date: app.today(), minutes: f.minutes(), note: f.note().trim(), blockId: `complete:${w.id}`, createdAt: at }] }), 'Marked as watched');
    } }, 'Save'))));
}

function watchForm(app: App): HTMLElement {
  let minutes = 15;
  let plan = false;
  const title = h('input', { class: 'input', id: 'watch-title', maxlength: '200', placeholder: 'Title', 'aria-label': 'Title' });
  const url = h('input', { class: 'input', id: 'watch-url', type: 'url', maxlength: '2000', placeholder: 'Link (optional)', 'aria-label': 'Link' });
  const lenRow = h('div');
  const planRow = h('div');
  const draw = () => {
    lenRow.replaceChildren(chips([5, 10, 15, 20, 30, 45, 60, 90].map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'Length'));
    planRow.replaceChildren(chips([{ value: 'no', label: 'Just save it' }, { value: 'yes', label: 'Give it time this week' }] as const, plan ? 'yes' : 'no', (v) => { plan = v === 'yes'; draw(); }, 'Plan'));
  };
  draw();
  const add = () => {
    let t = title.value.trim();
    const u = url.value.trim();
    if (u && !/^https?:\/\//i.test(u)) return toast('Links start with http:// or https://');
    if (!t && u) t = u.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60);
    if (!t) return toast('Add a title or a link');
    const w: Watch = { id: uid(), title: t.slice(0, 200), url: u || null, minutes, plan, watched: false, watchedAt: null, createdAt: new Date().toISOString() };
    title.value = '';
    url.value = '';
    app.update((s) => ({ ...s, watch: [...s.watch, w] }), plan ? 'Saved — it’ll get a slot in a free evening' : 'Saved to To watch');
  };
  return h('details', { class: 'own card-form', open: !app.state.watch.length }, h('summary', null, 'Add a video'),
    h('div', { class: 'form' }, title, url, h('span', { class: 'label' }, 'Length'), lenRow, planRow, h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Save')));
}


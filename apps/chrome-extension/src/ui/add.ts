/** The add box: type and press Enter. Everything else is optional. */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { chips, h, mount, svg, toast } from '../dom.ts';
import { PRIORITY_LABEL, uid, type Commitment, type Priority, type Task, type Watch } from '../model.ts';
import { nextSlotFor, type WeekPlan } from '../plan.ts';
import { parseEntry, type EntryType } from '../quickadd.ts';
import { dur, fmtDay, fmtTime, relDay, relDayLower, thisWeekStart, type App } from './core.ts';

const TYPES: { value: EntryType; label: string }[] = [
  { value: 'task', label: 'Task' },
  { value: 'homework', label: 'Homework' },
  { value: 'event', label: 'Event' },
  { value: 'watch', label: 'To watch' },
];
const PRIORITIES = (['low', 'medium', 'high'] as const).map((p) => ({ value: p, label: PRIORITY_LABEL[p] }));
const PLACEHOLDER: Record<EntryType, string> = {
  task: 'Add a task…',
  homework: 'Add homework…  e.g. Worksheet 4 30m #maths',
  event: 'Add an appointment…  e.g. Dentist thu 4pm',
  watch: 'Add a video…  paste a link or a title',
};

/** `preferType` follows the tab you're on (Homework on the Homework tab, and so on). */
export function quickAdd(app: App, preferType: () => EntryType | null): { el: HTMLElement; refresh: () => void } {
  let minutes = 30;
  let priority: Priority = 'medium';
  let due = '';
  let day = '';
  let type: EntryType | null = null;
  /** What the text looks like, when you haven't picked a type yourself. */
  let detected: EntryType = 'task';
  const today = () => app.today();
  const input = h('input', { class: 'qa-input', id: 'quick-add', type: 'text', maxlength: '300', autocomplete: 'off', spellcheck: 'false', placeholder: 'Add a task…', 'aria-label': 'Add something' });
  const hint = h('p', { class: 'qa-hint', 'aria-live': 'polite' });
  const opts = h('div', { class: 'qa-opts' });
  const effectiveType = () => type ?? preferType() ?? undefined;
  const keep = (el: HTMLElement) => { el.addEventListener('mousedown', (e) => { if ((e.target as HTMLElement).tagName !== 'SELECT') e.preventDefault(); }); return el; };
  const sel = (label: string, value: string, options: { v: string; l: string }[], set: (v: string) => void) => {
    const s = h('select', { class: 'qa-select', 'aria-label': label, onChange: (e: Event) => { set((e.target as HTMLSelectElement).value); preview(); } }, options.map((o) => h('option', { value: o.v }, o.l)));
    s.value = value;
    return s;
  };
  const dayList = (first: string) => {
    const t = today();
    return [{ v: '', l: first }, { v: t, l: 'Today' }, { v: addDays(t, 1), l: 'Tomorrow' }, ...[2, 3, 4, 5, 6].map((n) => ({ v: addDays(t, n), l: fmtDay(addDays(t, n), { weekday: 'long' }) }))];
  };
  const drawOpts = () => {
    const t = effectiveType() ?? detected;
    mount(opts,
      keep(chips(TYPES, t, (v) => { type = v; input.placeholder = PLACEHOLDER[v]; drawOpts(); preview(); input.focus(); }, 'Type')),
      t === 'event' ? h('p', { class: 'qa-hint' }, 'Type the day and time, like “Dentist thu 4pm” or “Match sat 10am 2h”.') : keep(chips((t === 'watch' ? [5, 10, 15, 30, 60] : [15, 30, 60, 120, 180]).map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; drawOpts(); preview(); input.focus(); }, 'How long')),
      t === 'task' || t === 'homework'
        ? h('div', { class: 'qa-row' },
          keep(chips(PRIORITIES, priority, (v) => { priority = v; drawOpts(); preview(); input.focus(); }, 'Priority')),
          h('div', { class: 'qa-selects' },
            sel('Do it on', day, dayList('Any day'), (v) => { day = v; }),
            sel('Deadline', due, dayList(t === 'homework' ? 'Due tomorrow' : 'No deadline'), (v) => { due = v; })))
        : null,
    );
  };
  const parse = () => parseEntry(input.value, today(), { minutes, priority, type: effectiveType(), due: due || null, day: day || null });
  const preview = () => {
    const p = input.value.trim() ? parse() : null;
    const seen: EntryType = !p ? 'task' : p.kind === 'commitment' ? 'event' : p.kind;
    if (!effectiveType() && seen !== detected) {
      detected = seen;
      drawOpts();
    }
    hint.textContent = !p
      ? 'Tip: “Essay 2h !high by fri” · “Revise 45m on wed” · “Worksheet 30m #maths” · “Dentist thu 4pm”'
      : p.kind === 'commitment' ? `Appointment · ${p.understood.join(' · ')}` : p.understood.length ? `Got it · ${p.understood.join(' · ')}` : 'Press Enter to add';
  };
  const add = () => {
    const p = parse();
    if (!p) return input.focus();
    input.value = '';
    const t = today();
    if (p.kind === 'commitment') {
      const c: Commitment = { id: uid(), title: p.title, from: p.from, to: p.to, days: [], date: p.date, holidayOff: false };
      app.update((s) => ({ ...s, commitments: [...s.commitments, c] }), `${c.title} · ${relDay(c.date!, t)} ${c.from}–${c.to}. Your plan works around it.`);
    } else if (p.kind === 'watch') {
      const w: Watch = { id: uid(), title: p.title, url: p.url, minutes: p.minutes, plan: false, watched: false, watchedAt: null, createdAt: new Date().toISOString() };
      app.update((s) => ({ ...s, watch: [...s.watch, w] }), `Added to To watch`);
    } else {
      const task: Task = {
        id: uid(), title: p.title, kind: p.kind, subject: p.subject, habitId: null, minutes: p.minutes, priority: p.priority,
        due: p.due, day: p.day, at: p.at, notBefore: null, done: false, doneAt: null, createdAt: new Date().toISOString(),
      };
      app.update((s) => ({ ...s, tasks: [...s.tasks, task] }));
      const start = thisWeekStart(app);
      const weeks: WeekPlan[] = [app.week(start), app.week(addDays(start, 7))];
      const slot = nextSlotFor(weeks, 'task', task.id, app.now());
      toast(slot ? `Planned for ${relDayLower(slot.date, t)} at ${fmtTime(slot.start, app.tz)}` : 'Added — there isn’t room for it yet. See the list for options.');
    }
    due = '';
    day = '';
    drawOpts();
    preview();
  };
  input.addEventListener('input', preview);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); add(); } });
  const el = h('section', { class: 'qa', 'aria-label': 'Add something' },
    h('div', { class: 'qa-bar' }, svg('M8 3v10M3 8h10', 15), input, h('button', { type: 'button', class: 'qa-go', 'aria-label': 'Add to planner', title: 'Add to planner', onClick: add }, svg('M3 8h9M8.5 4l4 4-4 4', 14))),
    h('div', { class: 'qa-more' }, opts, hint));
  input.addEventListener('focus', () => el.classList.add('open'));
  input.addEventListener('blur', () => { if (!input.value) setTimeout(() => { if (document.activeElement !== input && !input.value && !el.contains(document.activeElement)) el.classList.remove('open'); }, 150); });
  const refresh = () => {
    if (type) return;
    const t = preferType() ?? 'task';
    input.placeholder = PLACEHOLDER[t];
    drawOpts();
    preview();
  };
  refresh();
  return { el, refresh };
}

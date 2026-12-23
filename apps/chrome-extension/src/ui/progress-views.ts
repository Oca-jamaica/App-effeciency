/** Goals and habits: what you're working towards, how it's going, and the notes you've kept. */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { checkbox, chips, h, mount, toast } from '../dom.ts';
import { HABIT_PRESETS, WHEN_LABEL, uid, type Goal, type Habit, type Log, type Milestone, type When } from '../model.ts';
import { loggedMinutes, nextSlotFor, type WeekPlan } from '../plan.ts';
import { goalProgress, habitProgress, historyOf } from '../progress.ts';
import { DAY_OPTIONS, daysLabel, dur, fmtDay, fmtTime, relDay, relDayLower, thisWeekStart, type App } from './core.ts';
import { openLogSession, openNote, presets, section, sheet } from './kit.ts';

const WHENS = (['any', 'morning', 'afternoon', 'evening'] as const).map((w) => ({ value: w, label: WHEN_LABEL[w] }));
const bar = (v: number | null) => h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(Math.min(1, Math.max(0, v ?? 0)) * 100)}%` } }));
const toggleDay = (days: number[], d: number) => (days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort());

function weeks(app: App): WeekPlan[] {
  const start = thisWeekStart(app);
  return [app.week(start), app.week(addDays(start, 7))];
}

function historyList(app: App, logs: Log[], close: () => void): HTMLElement {
  if (!logs.length) return h('p', { class: 'muted small' }, 'Nothing logged yet. Tick it off when it’s done, or log time you spent.');
  return h('ul', { class: 'history' }, logs.slice(0, 30).map((l) => h('li', null,
    h('span', { class: 'h-date' }, fmtDay(l.date)),
    h('span', { class: 'h-min' }, dur(l.minutes)),
    h('button', { type: 'button', class: `h-note${l.note ? '' : ' empty'}`, onClick: () => { close(); openNote(app, l.id); } }, l.note || 'Add a note'))));
}

// ───────────────────────────── goals ─────────────────────────────

export function goalSummary(g: Goal): string {
  const days = g.days.length ? ` · ${daysLabel(g.days)}` : '';
  if (g.mode === 'by-date') return `${dur(g.minutes)} before ${fmtDay(g.date!, { weekday: 'short', day: 'numeric', month: 'short' })}${days}`;
  return `${dur(g.minutes)} a week${days}${g.date ? ` · until ${fmtDay(g.date, { day: 'numeric', month: 'short' })}` : ''}`;
}

export function goalsView(app: App): HTMLElement {
  const today = app.today();
  const ws = weeks(app);
  const active = app.state.goals.filter((g) => !g.done && !(g.mode === 'by-date' && g.date && g.date < today));
  const finished = app.state.goals.filter((g) => g.done || (g.mode === 'by-date' && g.date && g.date < today));
  const card = (g: Goal) => {
    const p = goalProgress(app.state, g, today);
    const slot = nextSlotFor(ws, 'goal', g.id, app.now());
    return h('button', { type: 'button', class: 'goal-card', onClick: () => openGoal(app, g) },
      h('div', { class: 'between' }, h('span', { class: 'goal-title' }, g.title), g.mode === 'by-date' && p.daysLeft !== null ? h('span', { class: `badge${p.daysLeft <= 3 ? ' soon' : ''}` }, p.daysLeft === 0 ? 'Today' : `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'}`) : null),
      h('span', { class: 'goal-sub' }, goalSummary(g)),
      bar(p.target ? p.done / p.target : 0),
      h('span', { class: 'goal-sub' },
        `${dur(p.done)} of ${dur(p.target)}${g.mode === 'weekly' ? ' this week' : ''}`,
        slot ? ` · next ${relDayLower(slot.date, today)} ${fmtTime(slot.start, app.tz)}` : '',
        p.nextMilestone ? ` · next: ${p.nextMilestone.title}${p.nextMilestone.date ? ` (${fmtDay(p.nextMilestone.date, { day: 'numeric', month: 'short' })})` : ''}` : ''));
  };
  return h('div', { class: 'stack-lg' },
    h('div', { class: 'two-buttons' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => openGoalEditor(app, null, 'weekly') }, 'New goal'),
      h('button', { type: 'button', class: 'btn', onClick: () => openGoalEditor(app, null, 'by-date') }, 'Study for a test')),
    active.length ? h('div', { class: 'goal-list' }, active.map(card)) : h('div', { class: 'empty' }, h('p', null, 'No goals yet.'), h('p', { class: 'muted small' }, 'A goal gets time every week, slotted in wherever your calendar has room. For a test, give the date and how much revision you need.')),
    finished.length ? section('Finished', null, h('div', { class: 'goal-list done' }, finished.map(card))) : null);
}

export function openGoal(app: App, g: Goal): void {
  const today = app.today();
  const p = goalProgress(app.state, g, today);
  let s: { close: () => void } | null = null;
  const close = () => s?.close();
  const ms = h('div', { class: 'stack' });
  const drawMilestones = () => {
    const goal = app.state.goals.find((x) => x.id === g.id) ?? g;
    const setMs = (list: Milestone[]) => app.update((st) => ({ ...st, goals: st.goals.map((x) => (x.id === g.id ? { ...x, milestones: list } : x)) }));
    const title = h('input', { class: 'input', id: 'ms-title', maxlength: '120', placeholder: 'e.g. Past paper 1, Chapter 3 test', 'aria-label': 'Milestone' });
    const date = h('input', { class: 'input', id: 'ms-date', type: 'date', 'aria-label': 'Date (optional)' });
    mount(ms,
      goal.milestones.length ? h('ul', { class: 'list' }, [...goal.milestones].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999')).map((m) => h('li', null,
        checkbox(m.done, `${m.title} done`, () => { setMs(goal.milestones.map((x) => (x.id === m.id ? { ...x, done: !x.done, doneAt: x.done ? null : new Date().toISOString() } : x))); drawMilestones(); }),
        h('div', { class: 'list-main' }, h('span', { class: `list-title${m.done ? ' struck' : ''}` }, m.title), m.date ? h('span', { class: 'list-sub' }, `${relDay(m.date, today, 'long')}, ${fmtDay(m.date, { day: 'numeric', month: 'short' })}`) : null),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Remove ${m.title}`, onClick: () => { setMs(goal.milestones.filter((x) => x.id !== m.id)); drawMilestones(); } }, '×')))) : h('p', { class: 'muted small' }, 'Break it into steps, or add test dates — they show on your calendar.'),
      h('div', { class: 'inline-add' }, title, date, h('button', { type: 'button', class: 'btn', onClick: () => {
        if (!title.value.trim()) return toast('Name the milestone');
        setMs([...goal.milestones, { id: uid(), title: title.value.trim().slice(0, 120), date: date.value || null, done: false, doneAt: null }]);
        drawMilestones();
      } }, 'Add')));
  };
  drawMilestones();
  const perDay = g.mode === 'by-date' && p.daysLeft ? Math.ceil(Math.max(0, p.target - p.done) / Math.max(1, p.daysLeft)) : null;
  s = sheet(g.title, h('div', { class: 'stack-lg' },
    h('div', { class: 'stack' },
      h('span', { class: 'muted' }, goalSummary(g)),
      bar(p.target ? p.done / p.target : 0),
      h('span', { class: 'label strong' }, `${dur(p.done)} of ${dur(p.target)}${g.mode === 'weekly' ? ' this week' : ' done'}`),
      g.mode === 'by-date' && p.daysLeft !== null ? h('span', { class: 'muted small' }, `${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} to go${perDay ? ` · about ${dur(perDay)} a day keeps you on track` : ''}`) : null,
      g.mode === 'weekly' ? h('div', { class: 'weeks' }, p.weeks.map((w) => h('div', { class: 'wk' }, h('div', { class: 'wk-bar' }, h('div', { style: { height: `${Math.round(Math.min(1, w.minutes / Math.max(1, g.minutes)) * 100)}%` } })), h('span', null, fmtDay(w.start, { day: 'numeric', month: 'short' }))))) : null),
    section('Milestones', null, ms),
    section('Sessions', `${dur(loggedMinutes(app.state, 'goal', g.id))} in total`, historyList(app, historyOf(app.state, 'goal', g.id), close)),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => { close(); openLogSession(app, 'goal', g.id, g.title, 30); } }, 'Log time'),
      h('button', { type: 'button', class: 'btn', onClick: () => { close(); openGoalEditor(app, g, g.mode); } }, 'Edit'),
      h('button', { type: 'button', class: 'btn', onClick: () => { close(); app.update((st) => ({ ...st, goals: st.goals.map((x) => (x.id === g.id ? { ...x, done: !x.done } : x)) }), g.done ? 'Back in progress' : `Achieved — ${g.title}`); } }, g.done ? 'Not finished' : 'Mark achieved'),
      h('button', { type: 'button', class: 'btn danger', onClick: () => { close(); const before = app.state; app.update((st) => ({ ...st, goals: st.goals.filter((x) => x.id !== g.id), blocks: st.blocks.filter((b) => !(b.refType === 'goal' && b.refId === g.id && b.status === 'planned')) }), `Deleted “${g.title}”`, before); } }, 'Delete'))), { wide: true });
}

export function openGoalEditor(app: App, g: Goal | null, startMode: Goal['mode']): void {
  const today = app.today();
  let mode = g?.mode ?? startMode;
  let minutes = g?.minutes ?? (mode === 'weekly' ? 120 : 240);
  let days = g?.days ?? [];
  let when: When = g?.when ?? 'any';
  const title = h('input', { class: 'input', id: 'goal-title', value: g?.title ?? '', maxlength: '120', placeholder: mode === 'by-date' ? 'e.g. Maths test' : 'e.g. Learn Spanish', 'aria-label': 'Goal' });
  const date = h('input', { class: 'input', id: 'goal-date', type: 'date', value: g?.date ?? '', min: today, 'aria-label': 'Date' });
  const body = h('div', { class: 'stack' });
  const draw = () => mount(body,
    chips([{ value: 'weekly', label: 'Time every week' }, { value: 'by-date', label: 'Before a date (a test)' }] as const, mode, (v) => { mode = v; minutes = v === 'weekly' ? 120 : 240; title.placeholder = v === 'by-date' ? 'e.g. Maths test' : 'e.g. Learn Spanish'; draw(); }, 'Kind of goal'),
    h('span', { class: 'label' }, mode === 'weekly' ? 'Time each week' : 'Total time before the date'),
    chips((mode === 'weekly' ? [30, 60, 120, 180, 300, 480] : [60, 120, 240, 360, 600, 900]).map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'Time'),
    h('label', { class: 'field' }, h('span', { class: 'label' }, mode === 'weekly' ? 'Until (optional)' : 'Test or deadline date'), date),
    h('span', { class: 'label' }, 'Which days (none picked = any day)'),
    chips(DAY_OPTIONS, days, (d) => { days = toggleDay(days, d); draw(); }, 'Days'),
    h('span', { class: 'label' }, 'Best time'),
    chips(WHENS, when, (v) => { when = v; draw(); }, 'Best time'));
  draw();
  const s = sheet(g ? 'Edit goal' : mode === 'by-date' ? 'Study for a test' : 'New goal', h('div', { class: 'stack' }, title, body,
    h('p', { class: 'muted small' }, 'Its time is slotted in wherever your calendar has room, around commitments, homework and habits.'),
    h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onClick: () => {
      const t = title.value.trim();
      if (!t) return toast('Name the goal');
      if (mode === 'by-date' && !date.value) return toast('Add the test or deadline date');
      if (mode === 'by-date' && date.value <= today) return toast('Pick a date after today');
      s.close();
      const goal: Goal = { id: g?.id ?? uid(), title: t.slice(0, 120), mode, minutes, date: date.value || null, days, when, milestones: g?.milestones ?? [], done: g?.done ?? false, createdAt: g?.createdAt ?? new Date().toISOString() };
      app.update((st) => ({ ...st, goals: g ? st.goals.map((x) => (x.id === g.id ? goal : x)) : [...st.goals, goal] }), g ? 'Saved — your week has been re-planned' : `${goal.title} added — time is being slotted in`);
    } }, 'Save'))));
}

// ───────────────────────────── habits ─────────────────────────────

export function habitSchedule(hb: Pick<Habit, 'freq' | 'days' | 'timesPerWeek' | 'at'>): string {
  const base = hb.freq === 'days' ? daysLabel(hb.days) : `${hb.timesPerWeek}× a week${hb.days.length ? ` (${daysLabel(hb.days)})` : ''}`;
  return hb.at ? `${base} at ${hb.at}` : base;
}

function weekDots(app: App, hb: Habit): HTMLElement {
  const p = habitProgress(app.state, hb, app.today());
  const week = p.grid.slice(-7);
  return h('span', { class: 'dots7', 'aria-label': `${p.weekDone} of ${p.weekTarget} this week` }, week.map((g) => h('span', { class: `dot7 ${g.mark}`, title: `${fmtDay(g.date)}: ${g.mark}` })));
}

export function habitsView(app: App): HTMLElement {
  const today = app.today();
  const unused = HABIT_PRESETS.filter((p) => !app.state.habits.some((x) => x.name.toLowerCase() === p.name.toLowerCase()));
  return h('div', { class: 'stack-lg' },
    app.state.habits.length ? h('ul', { class: 'habit-list' }, app.state.habits.map((hb) => {
      const p = habitProgress(app.state, hb, today);
      return h('li', null, h('button', { type: 'button', class: 'habit-row', onClick: () => openHabit(app, hb) },
        h('div', { class: 'list-main' },
          h('span', { class: 'list-title' }, hb.name),
          h('span', { class: 'list-sub' }, `${dur(hb.minutes)} · ${habitSchedule(hb)}`)),
        h('div', { class: 'habit-stats' },
          weekDots(app, hb),
          h('span', { class: 'muted small' }, `${p.weekDone}/${p.weekTarget} this week${p.streak > 1 ? ` · ${p.streak}-${p.streakUnit === 'weeks' ? 'week' : 'day'} streak` : ''}${p.rate !== null ? ` · ${Math.round(p.rate * 100)}%` : ''}`))));
    })) : h('div', { class: 'empty' }, h('p', null, 'No habits yet.'), h('p', { class: 'muted small' }, 'Pick one below or make your own. Each is planned on the right days, and you can see how you’re doing.')),
    presets(unused, (p) => p.name, (p) => `${dur(p.minutes)} · ${habitSchedule(p)}`, (p) => app.update((x) => ({ ...x, habits: [...x.habits, { ...p, id: uid(), createdAt: new Date().toISOString() }] }), `${p.name} added`)),
    h('button', { type: 'button', class: 'btn', onClick: () => openHabitEditor(app, null) }, 'New habit'));
}

export function openHabit(app: App, hb: Habit): void {
  const today = app.today();
  const p = habitProgress(app.state, hb, today);
  let s: { close: () => void } | null = null;
  const close = () => s?.close();
  const rows = [0, 1, 2, 3].map((r) => p.grid.slice(r * 7, r * 7 + 7));
  s = sheet(hb.name, h('div', { class: 'stack-lg' },
    h('div', { class: 'stack' },
      h('span', { class: 'muted' }, `${dur(hb.minutes)} · ${habitSchedule(hb)}${hb.when !== 'any' ? ` · ${WHEN_LABEL[hb.when].toLowerCase()}` : ''}`),
      h('div', { class: 'stat-row' },
        h('div', { class: 'stat' }, h('strong', null, `${p.weekDone}/${p.weekTarget}`), h('span', null, 'this week')),
        h('div', { class: 'stat' }, h('strong', null, String(p.streak)), h('span', null, `${p.streakUnit === 'weeks' ? 'week' : 'day'} streak`)),
        h('div', { class: 'stat' }, h('strong', null, String(p.best)), h('span', null, 'best')),
        h('div', { class: 'stat' }, h('strong', null, p.rate === null ? '—' : `${Math.round(p.rate * 100)}%`), h('span', null, 'last 30 days')))),
    section('Last four weeks', null,
      h('div', { class: 'grid28' },
        h('div', { class: 'g-row g-head' }, ['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d) => h('span', null, d))),
        rows.map((r) => h('div', { class: 'g-row' }, r.map((g) => h('span', { class: `g-cell ${g.mark}${g.date === today ? ' today' : ''}`, title: `${fmtDay(g.date, { weekday: 'long', day: 'numeric', month: 'short' })}: ${g.mark}` }))))),
      h('div', { class: 'legend small' }, h('span', { class: 'lg done' }, 'Done'), h('span', { class: 'lg missed' }, 'Missed'), h('span', { class: 'lg skipped' }, 'Skipped'))),
    section('History', null, historyList(app, historyOf(app.state, 'habit', hb.id), close)),
    h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => { close(); openLogSession(app, 'habit', hb.id, hb.name, hb.minutes); } }, 'Log a session'),
      h('button', { type: 'button', class: 'btn', onClick: () => { close(); openHabitEditor(app, hb); } }, 'Edit'),
      h('button', { type: 'button', class: 'btn danger', onClick: () => { close(); const before = app.state; app.update((st) => ({ ...st, habits: st.habits.filter((x) => x.id !== hb.id), blocks: st.blocks.filter((b) => !(b.refType === 'habit' && b.refId === hb.id && b.status === 'planned')) }), `${hb.name} removed`, before); } }, 'Remove'))), { wide: true });
}

export function openHabitEditor(app: App, hb: Habit | null): void {
  let minutes = hb?.minutes ?? 30;
  let freq: Habit['freq'] = hb?.freq ?? 'days';
  let days = hb?.days ?? [1, 2, 3, 4, 5];
  let times = hb?.timesPerWeek ?? 3;
  let when: When = hb?.when ?? 'any';
  const name = h('input', { class: 'input', id: 'habit-name', value: hb?.name ?? '', maxlength: '80', placeholder: 'e.g. Piano practice', 'aria-label': 'Habit' });
  const at = h('input', { class: 'input', id: 'habit-at', type: 'time', value: hb?.at ?? '', 'aria-label': 'Set time (optional)' });
  const body = h('div', { class: 'stack' });
  const draw = () => mount(body,
    h('span', { class: 'label' }, 'How long'),
    chips([10, 15, 20, 30, 45, 60, 90, 120].map((m) => ({ value: m, label: dur(m) })), minutes, (v) => { minutes = v; draw(); }, 'How long'),
    h('span', { class: 'label' }, 'How often'),
    chips([{ value: 'days', label: 'On set days' }, { value: 'times', label: 'Times a week' }] as const, freq, (v) => { freq = v; draw(); }, 'How often'),
    freq === 'times' ? chips([1, 2, 3, 4, 5, 6].map((n) => ({ value: n, label: `${n}×` })), times, (v) => { times = v; draw(); }, 'Times a week') : null,
    h('span', { class: 'label' }, freq === 'days' ? 'Which days' : 'Only on these days (optional)'),
    chips(DAY_OPTIONS, days, (d) => { days = toggleDay(days, d); draw(); }, 'Days'),
    h('span', { class: 'label' }, 'Best time'),
    chips(WHENS, when, (v) => { when = v; draw(); }, 'Best time'),
    h('label', { class: 'field' }, h('span', { class: 'label' }, 'At a set time (optional)'), at));
  draw();
  const s = sheet(hb ? 'Edit habit' : 'New habit', h('div', { class: 'stack' }, name, body, h('div', { class: 'actions' }, h('button', { type: 'button', class: 'btn primary', onClick: () => {
    const n = name.value.trim();
    if (!n) return toast('Name the habit');
    if (freq === 'days' && !days.length) return toast('Pick at least one day');
    s.close();
    const habit: Habit = { id: hb?.id ?? uid(), name: n.slice(0, 80), minutes, freq, days, timesPerWeek: freq === 'days' ? days.length : times, when, at: at.value || null, createdAt: hb?.createdAt ?? new Date().toISOString() };
    app.update((st) => ({ ...st, habits: hb ? st.habits.map((x) => (x.id === hb.id ? habit : x)) : [...st.habits, habit] }), hb ? 'Saved — your week has been re-planned' : `${habit.name} added to your week`);
  } }, 'Save'))));
}

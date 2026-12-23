/** Settings: fixed commitments, holidays, working hours and preferences, and your data. */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { chips, h, mount, toast } from '../dom.ts';
import { toIcs } from '../ics.ts';
import { COMMITMENT_PRESETS, WHEN_LABEL, emptyState, uid, type Commitment, type Holiday, type State } from '../model.ts';
import type { WeekPlan } from '../plan.ts';
import { DAY_OPTIONS, daysLabel, dur, fmtDay, relDay, type App } from './core.ts';
import { X_ICON, iconBtn, presets, section } from './kit.ts';

const WHENS = (['any', 'morning', 'afternoon', 'evening'] as const).map((w) => ({ value: w, label: WHEN_LABEL[w] }));
const toggleDay = (days: number[], d: number) => (days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort());

function commitmentForm(app: App): HTMLElement {
  let repeat: 'weekly' | 'once' = 'weekly';
  let days = [1, 2, 3, 4, 5];
  let holidayOff = true;
  const name = h('input', { class: 'input', id: 'commit-name', maxlength: '80', placeholder: 'e.g. School, Football training', 'aria-label': 'Commitment' });
  const from = h('input', { class: 'input', id: 'commit-from', type: 'time', value: '09:00', 'aria-label': 'From' });
  const to = h('input', { class: 'input', id: 'commit-to', type: 'time', value: '10:00', 'aria-label': 'To' });
  const date = h('input', { class: 'input', id: 'commit-date', type: 'date', value: app.today(), min: app.today(), 'aria-label': 'Date' });
  const body = h('div', { class: 'stack' });
  const draw = () => mount(body,
    chips([{ value: 'weekly', label: 'Every week' }, { value: 'once', label: 'Just once' }] as const, repeat, (v) => { repeat = v; draw(); }, 'Repeats'),
    repeat === 'weekly' ? chips(DAY_OPTIONS, days, (d) => { days = toggleDay(days, d); draw(); }, 'Days') : date,
    h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'From'), from), h('label', { class: 'field' }, h('span', { class: 'label' }, 'To'), to)),
    repeat === 'weekly' ? chips([{ value: 'off', label: 'Off during holidays' }, { value: 'on', label: 'Carries on in holidays' }] as const, holidayOff ? 'off' : 'on', (v) => { holidayOff = v === 'off'; draw(); }, 'Holidays') : null);
  draw();
  const add = () => {
    if (!name.value.trim()) return toast('Name it, like School');
    if (!from.value || !to.value || to.value <= from.value) return toast('The end time must be after the start');
    if (repeat === 'weekly' && !days.length) return toast('Pick at least one day');
    if (repeat === 'once' && !date.value) return toast('Pick the date');
    const c: Commitment = { id: uid(), title: name.value.trim().slice(0, 80), from: from.value, to: to.value, days: repeat === 'weekly' ? days : [], date: repeat === 'once' ? date.value : null, holidayOff: repeat === 'weekly' && holidayOff };
    name.value = '';
    app.update((s) => ({ ...s, commitments: [...s.commitments, c] }), `${c.title} added — nothing will be planned over it`);
  };
  return h('details', { class: 'own' }, h('summary', null, 'Add your own'), h('div', { class: 'form' }, name, body, h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add commitment')));
}

export function commitmentsSection(app: App): HTMLElement {
  const s = app.state;
  const today = app.today();
  const weekly = s.commitments.filter((c) => !c.date);
  const once = s.commitments.filter((c) => c.date && c.date >= today).sort((a, b) => (a.date! + a.from).localeCompare(b.date! + b.from));
  const unused = COMMITMENT_PRESETS.filter((p) => !s.commitments.some((x) => x.title.toLowerCase() === p.title.toLowerCase()));
  const row = (c: Commitment) => h('li', null,
    h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, c.title), h('span', { class: 'list-sub' }, `${c.date ? `${relDay(c.date, today, 'long')}, ${fmtDay(c.date, { day: 'numeric', month: 'short' })}` : daysLabel(c.days)} · ${c.from}–${c.to}${!c.date ? (c.holidayOff ? ' · off in holidays' : ' · carries on in holidays') : ''}`)),
    !c.date ? h('button', { type: 'button', class: 'chip small', title: 'Does it happen in the holidays?', onClick: () => app.update((x) => ({ ...x, commitments: x.commitments.map((y) => (y.id === c.id ? { ...y, holidayOff: !y.holidayOff } : y)) })) }, c.holidayOff ? 'Off in holidays' : 'In holidays too') : null,
    iconBtn(`Remove ${c.title}`, X_ICON, () => { const before = app.state; app.update((x) => ({ ...x, commitments: x.commitments.filter((y) => y.id !== c.id) }), `${c.title} removed`, before); }));
  return section('Fixed commitments', 'nothing is planned over these',
    weekly.length || once.length ? h('ul', { class: 'list' }, weekly.map(row), once.map(row)) : null,
    presets(unused, (p) => p.title, (p) => `${daysLabel(p.days)} · ${p.from}–${p.to}`, (p) => app.update((x) => ({ ...x, commitments: [...x.commitments, { ...p, id: uid() }] }), `${p.title} added`)),
    commitmentForm(app),
    h('p', { class: 'muted small' }, 'Tip: type an appointment with a time in the add box, like “Dentist thu 4pm”.'));
}

export function holidaysSection(app: App): HTMLElement {
  const today = app.today();
  const list = app.state.holidays.filter((x) => x.to >= today).sort((a, b) => a.from.localeCompare(b.from));
  const name = h('input', { class: 'input', id: 'hol-name', maxlength: '60', placeholder: 'e.g. Christmas holidays', 'aria-label': 'Name' });
  const from = h('input', { class: 'input', id: 'hol-from', type: 'date', value: today, 'aria-label': 'From' });
  const to = h('input', { class: 'input', id: 'hol-to', type: 'date', value: addDays(today, 6), 'aria-label': 'To' });
  const add = () => {
    if (!from.value || !to.value || to.value < from.value) return toast('The holiday must end on or after it starts');
    const hol: Holiday = { id: uid(), name: name.value.trim().slice(0, 60) || 'Holiday', from: from.value, to: to.value };
    name.value = '';
    app.update((s) => ({ ...s, holidays: [...s.holidays, hol] }), `${hol.name} added — those days are free`);
  };
  return section('Holidays', 'school-type commitments are off; weekend hours apply',
    list.length ? h('ul', { class: 'list' }, list.map((x) => h('li', null,
      h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, x.name), h('span', { class: 'list-sub' }, `${fmtDay(x.from)} – ${fmtDay(x.to)}${x.from <= today ? ' · now' : ''}`)),
      iconBtn(`Remove ${x.name}`, X_ICON, () => { const before = app.state; app.update((s) => ({ ...s, holidays: s.holidays.filter((y) => y.id !== x.id) }), `${x.name} removed`, before); })))) : h('p', { class: 'muted small' }, 'No holidays coming up.'),
    h('details', { class: 'own', open: !list.length }, h('summary', null, 'Add a holiday'),
      h('div', { class: 'form' }, name,
        h('div', { class: 'row2' }, h('label', { class: 'field' }, h('span', { class: 'label' }, 'From'), from), h('label', { class: 'field' }, h('span', { class: 'label' }, 'To'), to)),
        h('button', { type: 'button', class: 'btn primary', onClick: add }, 'Add holiday'))));
}

export function preferencesSection(app: App): HTMLElement {
  const p = app.state.prefs;
  const set = (patch: Partial<State['prefs']>, msg = 'Saved — your week has been re-planned') => app.update((s) => ({ ...s, prefs: { ...s.prefs, ...patch } }), msg);
  const time = (id: string, label: string, value: string, apply: (v: string) => void) =>
    h('label', { class: 'field' }, h('span', { class: 'label' }, label), h('input', { class: 'input', id, type: 'time', value, onChange: (e: Event) => { const v = (e.target as HTMLInputElement).value; if (v) apply(v); } }));
  const hoursRow = (key: 'weekdayHours' | 'weekendHours', title: string) =>
    h('div', null, h('span', { class: 'label strong' }, title), h('div', { class: 'row2' },
      time(`${key}-start`, 'From', p[key].start, (v) => (v < p[key].end ? set({ [key]: { ...p[key], start: v } }) : toast('Start before the end'))),
      time(`${key}-end`, 'Until', p[key].end, (v) => (v > p[key].start ? set({ [key]: { ...p[key], end: v } }) : toast('End after the start')))));
  return h('div', { class: 'stack-lg' },
    section('Working hours', 'only these hours are planned', hoursRow('weekdayHours', 'Weekdays'), hoursRow('weekendHours', 'Weekends and holidays')),
    section('How you like to work', null,
      h('span', { class: 'label' }, 'Best time for focused work'), chips(WHENS, p.focusWhen, (v) => set({ focusWhen: v })),
      h('span', { class: 'label' }, 'Most task time in one day'), chips([1, 2, 3, 4, 5, 6, 8].map((n) => ({ value: n, label: `${n}h` })), p.maxTaskHours, (v) => set({ maxTaskHours: v })),
      h('span', { class: 'label' }, 'Longest sitting before a break'), chips([30, 45, 60, 90, 120].map((m) => ({ value: m, label: dur(m) })), p.sessionMinutes, (v) => set({ sessionMinutes: v })),
      h('span', { class: 'label' }, 'Break length'), chips([5, 10, 15, 20].map((m) => ({ value: m, label: dur(m) })), p.breakMinutes, (v) => set({ breakMinutes: v })),
      h('span', { class: 'label' }, 'Gap around commitments'), chips([0, 10, 15, 30].map((m) => ({ value: m, label: m ? dur(m) : 'None' })), p.bufferMinutes, (v) => set({ bufferMinutes: v })),
      h('span', { class: 'label' }, 'Free time to keep each day'), chips([0, 30, 60, 90, 120, 180].map((m) => ({ value: m, label: m ? dur(m) : 'None' })), p.freeMinutes, (v) => set({ freeMinutes: v })),
      h('span', { class: 'label' }, 'Rest days (no tasks or goals)'), chips(DAY_OPTIONS, p.restDays, (d) => set({ restDays: toggleDay(p.restDays, d) }))));
}

export function settingsView(app: App, week: WeekPlan): HTMLElement {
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
    commitmentsSection(app),
    holidaysSection(app),
    preferencesSection(app),
    section('Your data', null,
      h('p', { class: 'muted small' }, 'Everything is stored in this browser only. Nothing is sent anywhere.'),
      h('div', { class: 'actions' },
        h('button', { type: 'button', class: 'btn', onClick: exportIcs }, 'Save this week as a calendar file'),
        h('button', { type: 'button', class: 'btn danger', onClick: () => { if (confirm('Erase everything — tasks, homework, goals, habits, notes, commitments and preferences? This can’t be undone.')) app.update(() => emptyState(), 'Everything erased'); } }, 'Erase everything'))));
}

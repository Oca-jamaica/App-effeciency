import test from 'node:test';
import assert from 'node:assert/strict';
import { localToUtc, utcToLocalMinutes } from '../../../packages/domain/src/index.ts';
import { emptyState, normalizeState, type State } from './model.ts';
import { notToday, planWeek, replanToday, toggleBlock, weekOf, type PlanItem } from './plan.ts';
import { parseEntry } from './quickadd.ts';
import { toIcs } from './ics.ts';

const TZ = 'Europe/London';
const MONDAY = '2026-12-28';
const at = (date: string, h: number, m = 0) => localToUtc(date, h * 60 + m, TZ);
const mins = (i: { start: number; end: number }) => (i.end - i.start) / 60_000;
const created = '2026-12-01T00:00:00Z';
const local = (ms: number) => utcToLocalMinutes(ms, TZ);

function student(): State {
  const s = emptyState();
  s.onboarded = true;
  s.commitments.push({ id: 'school', title: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30', date: null });
  s.commitments.push({ id: 'dentist', title: 'Dentist', days: [], from: '16:00', to: '17:00', date: '2026-12-30' });
  s.habits.push({ id: 'piano', name: 'Piano practice', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'afternoon', createdAt: created });
  s.habits.push({ id: 'gym', name: 'Exercise', minutes: 45, days: [], timesPerWeek: 3, when: 'any', createdAt: created });
  s.tasks.push({ id: 'essay', title: 'History essay', minutes: 150, priority: 'high', due: '2026-12-30', notBefore: null, done: false, doneAt: null, createdAt: created });
  s.tasks.push({ id: 'room', title: 'Tidy room', minutes: 30, priority: 'low', due: null, notBefore: null, done: false, doneAt: null, createdAt: created });
  s.tasks.push({ id: 'cv', title: 'Update CV', minutes: 60, priority: 'medium', due: null, notBefore: null, done: false, doneAt: null, createdAt: created });
  return s;
}

const all = (state: State, now: number): PlanItem[] => planWeek(state, weekOf(MONDAY).start, now, TZ).days.flatMap((d) => d.items);
const total = (items: PlanItem[], id: string) => items.filter((i) => i.refId === id && i.kind !== 'commitment').reduce((s, i) => s + mins(i), 0);

test('the week fits tasks and habits around fixed commitments, inside working hours', () => {
  const now = at(MONDAY, 7);
  const state = replanToday(student(), now, TZ);
  const week = planWeek(state, weekOf(MONDAY).start, now, TZ);
  const items = week.days.flatMap((d) => d.items);
  assert.equal(total(items, 'essay'), 150, 'the essay is planned in full');
  assert.ok(items.filter((i) => i.refId === 'essay').every((i) => i.date <= '2026-12-30'), 'before its deadline');
  assert.equal(total(items, 'room') + total(items, 'cv'), 90);
  assert.deepEqual(items.filter((i) => i.refId === 'piano').map((i) => i.date), ['2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'], 'piano on weekdays');
  assert.equal(items.filter((i) => i.refId === 'gym').length, 3, 'exercise three times');
  for (const d of week.days) {
    const fixed = d.items.filter((i) => i.kind === 'commitment');
    const weekend = ['2027-01-02', '2027-01-03'].includes(d.date);
    for (const i of d.items.filter((x) => x.kind !== 'commitment')) {
      for (const f of fixed) assert.ok(i.end <= f.start || i.start >= f.end, `${i.title} on ${d.date} avoids ${f.title}`);
      assert.ok(local(i.start) >= (weekend ? 9 * 60 : 8 * 60) && local(i.end) <= 22 * 60, `${i.title} on ${d.date} is inside working hours`);
    }
  }
  assert.ok(week.days.find((d) => d.date === '2026-12-30')!.items.some((i) => i.title === 'Dentist'), 'one-off commitment on its day');
  assert.deepEqual(week.overflow, []);
});

test('preferences shape the plan: session length, daily limit, rest days, focus time', () => {
  const s = student();
  s.prefs.sessionMinutes = 45;
  s.prefs.maxTaskHours = 1;
  s.prefs.restDays = [0, 6];
  s.prefs.focusWhen = 'evening';
  const items = all(replanToday(s, at(MONDAY, 7), TZ), at(MONDAY, 7));
  const tasks = items.filter((i) => i.kind === 'task');
  assert.ok(tasks.every((i) => mins(i) <= 45), 'no sitting longer than 45 minutes');
  const perDay = new Map<string, number>();
  for (const t of tasks) perDay.set(t.date, (perDay.get(t.date) ?? 0) + mins(t));
  assert.ok([...perDay.values()].every((m) => m <= 60), 'at most an hour of tasks a day');
  assert.ok(!tasks.some((t) => t.date === '2027-01-02' || t.date === '2027-01-03'), 'nothing on rest days');
  assert.ok(items.some((i) => i.refId === 'piano'), 'habits still happen');
  assert.ok(tasks.every((t) => local(t.start) >= 17 * 60), 'tasks in the evening, the preferred focus time');
});

test('today stays put as the day goes on, and missed work moves later', () => {
  let state = replanToday(student(), at(MONDAY, 7), TZ);
  const first = state.blocks.filter((b) => b.date === MONDAY && b.kind !== 'break');
  assert.ok(first.length > 0);
  assert.deepEqual(replanToday(state, at(MONDAY, 7), TZ).blocks, state.blocks, 'replanning with nothing changed changes nothing');
  assert.ok(first.every((b) => b.reason && !/^P\d/.test(b.reason)), 'every block explains itself in plain words');
  const b = first.find((x) => x.refType === 'task')!;
  state = replanToday(state, b.end + 60 * 60_000, TZ);
  assert.equal(state.blocks.find((x) => x.id === b.id)!.status, 'missed');
  const later = all(state, b.end + 60 * 60_000).filter((x) => x.refId === b.refId && (x.status === 'planned' || x.status === 'preview'));
  assert.ok(later.length > 0 && later.every((x) => x.start >= b.end), 'the work is planned again later');
});

test('ticking off, and “not today”', () => {
  const now = at(MONDAY, 15, 45);
  let state = replanToday(student(), now, TZ);
  const room = state.blocks.find((b) => b.refId === 'room' && b.date === MONDAY);
  if (room) {
    state = toggleBlock(state, room.id, now, TZ);
    assert.equal(state.tasks.find((t) => t.id === 'room')!.done, true, 'a task finishes when its time is done');
  }
  const piano = state.blocks.find((b) => b.refId === 'piano' && b.date === MONDAY)!;
  state = toggleBlock(state, piano.id, now, TZ);
  assert.ok(state.habitLog.includes(`piano|${MONDAY}|done`));
  state = toggleBlock(state, piano.id, now, TZ);
  assert.ok(!state.habitLog.some((k) => k.startsWith(`piano|${MONDAY}`)), 'and can be unticked');

  const cv = { kind: 'task' as const, refId: 'cv', blockId: null };
  state = notToday(state, cv, now, TZ);
  assert.equal(state.tasks.find((t) => t.id === 'cv')!.notBefore, '2026-12-29');
  assert.ok(!all(state, now).some((i) => i.refId === 'cv' && i.date === MONDAY && i.status !== 'done'), 'the task leaves today');
  const gymToday = all(state, now).some((i) => i.refId === 'gym' && i.date === MONDAY);
  if (gymToday) {
    state = notToday(state, { kind: 'habit', refId: 'gym', blockId: null }, now, TZ);
    const gym = all(state, now).filter((i) => i.refId === 'gym');
    assert.ok(!gym.some((i) => i.date === MONDAY), 'skipped today');
    assert.equal(gym.length, 3, 'a 3-times-a-week habit still gets three sessions');
  }
});

test('too much work is reported with how much is short, not silently dropped', () => {
  const s = student();
  s.prefs.maxTaskHours = 1;
  s.tasks.push({ id: 'big', title: 'Huge project', minutes: 600, priority: 'medium', due: '2026-12-29', notBefore: null, done: false, doneAt: null, createdAt: created });
  const now = at(MONDAY, 7);
  const week = planWeek(replanToday(s, now, TZ), MONDAY, now, TZ);
  const big = week.overflow.find((o) => o.refId === 'big');
  assert.ok(big && big.missingMinutes >= 480, `short by ${big?.missingMinutes}`);
});

test('saved data from the first version is upgraded, and damaged data loads safely', () => {
  const v1 = {
    version: 1,
    todos: [{ id: 'a', title: 'Essay', minutes: 60, priority: 'normal', due: null, done: false, doneAt: null, createdAt: created }],
    habits: [{ id: 'p', name: 'Piano', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'any', createdAt: created }],
    goals: [{ id: 'g', title: 'Spanish', minutesPerWeek: 120, createdAt: created }],
    busy: [{ id: 'b', label: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30' }],
    settings: { dayStart: '07:30', dayEnd: '21:00', maxHoursPerDay: 4, freeMinutes: 60, setupDone: true },
    blocks: [],
    habitDone: [`p|${MONDAY}`],
  };
  const s = normalizeState(v1);
  assert.equal(s.version, 2);
  assert.deepEqual(s.tasks.map((t) => [t.title, t.priority]), [['Essay', 'medium']]);
  assert.deepEqual(s.commitments.map((c) => c.title), ['School']);
  assert.deepEqual(s.habits.map((h) => [h.name, h.timesPerWeek]), [['Piano', null], ['Spanish', 2]]);
  assert.equal(s.prefs.weekdayHours.start, '07:30');
  assert.equal(s.prefs.maxTaskHours, 4);
  assert.ok(s.onboarded);
  assert.deepEqual(s.habitLog, [`p|${MONDAY}|done`]);

  assert.deepEqual(normalizeState('nonsense'), emptyState());
  const d = normalizeState({ version: 2, tasks: [{ id: 'x', title: 'ok', minutes: -5 }, null, { id: 'y' }], prefs: { weekdayHours: { start: '22:00', end: '08:00' }, maxTaskHours: 99 } });
  assert.equal(d.tasks.length, 1);
  assert.equal(d.tasks[0]!.minutes, 5);
  assert.deepEqual(d.prefs.weekdayHours, { start: '08:00', end: '22:00' }, 'impossible hours fall back to the defaults');
  assert.equal(d.prefs.maxTaskHours, 12);
});

test('the add box: tasks, and appointments with a time', () => {
  const p = parseEntry('History essay 1h30 !high by fri', MONDAY, { minutes: 30, priority: 'medium' })!;
  assert.deepEqual(p.kind === 'task' && [p.title, p.minutes, p.priority, p.due], ['History essay', 90, 'high', '2027-01-01']);
  const q = parseEntry('Buy milk', MONDAY, { minutes: 15, priority: 'low' })!;
  assert.deepEqual(q.kind === 'task' && [q.title, q.minutes, q.priority, q.due], ['Buy milk', 15, 'low', null]);
  const c = parseEntry('Dentist thu 4pm', MONDAY, { minutes: 30, priority: 'medium' })!;
  assert.deepEqual(c.kind === 'commitment' && [c.title, c.date, c.from, c.to], ['Dentist', '2026-12-31', '16:00', '17:00']);
  const c2 = parseEntry('Football training tomorrow 18:00 90m', MONDAY, { minutes: 30, priority: 'medium' })!;
  assert.deepEqual(c2.kind === 'commitment' && [c2.title, c2.date, c2.from, c2.to], ['Football training', '2026-12-29', '18:00', '19:30']);
  assert.equal(parseEntry('   ', MONDAY, { minutes: 30, priority: 'medium' }), null);
});

test('calendar file export', () => {
  const item: PlanItem = { key: 'x', date: MONDAY, start: at(MONDAY, 16), end: at(MONDAY, 17), title: 'Piano, scales; arpeggios', kind: 'habit', refId: 'p', status: 'planned', blockId: null, reason: '' };
  const ics = toIcs([item, { ...item, key: 'b', kind: 'commitment', title: 'School' }], at(MONDAY, 7));
  assert.match(ics, /SUMMARY:Piano\\, scales\\; arpeggios/);
  assert.match(ics, /DTSTART:20261228T160000Z/);
  assert.doesNotMatch(ics, /School/, 'commitments are not exported');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
});

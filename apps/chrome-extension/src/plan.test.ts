import test from 'node:test';
import assert from 'node:assert/strict';
import { localToUtc } from '../../../packages/domain/src/index.ts';
import { emptyState, normalizeState, type State } from './model.ts';
import { planWeek, replanToday, toggleBlock, weekOf } from './plan.ts';
import { parseTodo } from './quickadd.ts';
import { googleCalendarLink, toIcs } from './ics.ts';

const TZ = 'Europe/London';
const MONDAY = '2026-12-21';
const at = (date: string, h: number, m = 0) => localToUtc(date, h * 60 + m, TZ);
const mins = (i: { start: number; end: number }) => (i.end - i.start) / 60_000;
const created = '2026-12-01T00:00:00Z';

function student(): State {
  const s = emptyState();
  s.busy.push({ id: 'school', label: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30' });
  s.habits.push({ id: 'piano', name: 'Piano practice', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'any', createdAt: created });
  s.habits.push({ id: 'gym', name: 'Gym', minutes: 60, days: [], timesPerWeek: 3, when: 'any', createdAt: created });
  s.goals.push({ id: 'spanish', title: 'Spanish', minutesPerWeek: 120, createdAt: created });
  s.todos.push({ id: 'essay', title: 'History essay', minutes: 120, priority: 'high', due: '2026-12-23', done: false, doneAt: null, createdAt: created });
  s.todos.push({ id: 'room', title: 'Tidy room', minutes: 30, priority: 'low', due: null, done: false, doneAt: null, createdAt: created });
  return s;
}

test('the week fits to-dos, habits and goals around school', () => {
  const now = at(MONDAY, 7);
  const state = replanToday(student(), now, TZ);
  const week = planWeek(state, weekOf(MONDAY).start, now, TZ);
  assert.equal(week.days.length, 7);
  const all = week.days.flatMap((d) => d.items);
  const total = (kind: string, id: string) => all.filter((i) => i.kind === kind && i.refId === id).reduce((s, i) => s + mins(i), 0);
  assert.equal(total('todo', 'essay'), 120, 'the essay is planned in full');
  assert.ok(all.filter((i) => i.refId === 'essay').every((i) => i.date <= '2026-12-23'), 'before its deadline');
  assert.equal(total('todo', 'room'), 30);
  assert.equal(total('goal', 'spanish'), 120, 'the weekly goal gets its time');
  assert.ok(new Set(all.filter((i) => i.refId === 'spanish').map((i) => i.date)).size >= 3, 'spread across the week');
  assert.deepEqual(all.filter((i) => i.refId === 'piano').map((i) => i.date), ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25'], 'piano on weekdays');
  assert.equal(all.filter((i) => i.refId === 'gym').length, 3, 'gym three times');
  for (const d of week.days) {
    const school = d.items.find((i) => i.kind === 'busy');
    if (!school) continue;
    for (const i of d.items) if (i.kind !== 'busy') assert.ok(i.end <= school.start || i.start >= school.end, `${i.title} on ${d.date} avoids school`);
  }
  assert.deepEqual(week.overflow, []);
});

test('today stays put as the day goes on, and missed work moves later', () => {
  let state = replanToday(student(), at(MONDAY, 7), TZ);
  const first = state.blocks.filter((b) => b.date === MONDAY && b.kind !== 'break');
  assert.ok(first.length > 0);
  assert.deepEqual(replanToday(state, at(MONDAY, 7), TZ).blocks, state.blocks, 'replanning with nothing changed changes nothing');
  // Skip the first block: an hour after it ends it is marked missed and its work is planned again later.
  const b = first.find((x) => x.refType === 'todo')!;
  state = replanToday(state, b.end + 60 * 60_000, TZ);
  assert.equal(state.blocks.find((x) => x.id === b.id)!.status, 'missed');
  const later = state.blocks.filter((x) => x.refId === b.refId && x.status === 'planned');
  assert.ok(later.length > 0 && later.every((x) => x.start >= b.end), 'the work is planned again later');
});

test('ticking blocks off finishes to-dos and logs habits', () => {
  const now = at(MONDAY, 16);
  let state = replanToday(student(), now, TZ);
  const room = state.blocks.find((b) => b.refId === 'room');
  if (room) {
    state = toggleBlock(state, room.id, now, TZ);
    assert.equal(state.todos.find((t) => t.id === 'room')!.done, true);
  }
  const piano = state.blocks.find((b) => b.refId === 'piano' && b.date === MONDAY)!;
  state = toggleBlock(state, piano.id, now, TZ);
  assert.ok(state.habitDone.includes(`piano|${MONDAY}`));
  state = toggleBlock(state, piano.id, now, TZ);
  assert.ok(!state.habitDone.includes(`piano|${MONDAY}`), 'and can be unticked');
});

test('too much work is reported, not silently dropped', () => {
  const s = student();
  s.settings.maxHoursPerDay = 1;
  s.todos.push({ id: 'big', title: 'Huge project', minutes: 600, priority: 'normal', due: '2026-12-22', done: false, doneAt: null, createdAt: created });
  const now = at(MONDAY, 7);
  const week = planWeek(replanToday(s, now, TZ), MONDAY, now, TZ);
  assert.ok(week.overflow.some((o) => o.refId === 'big' && o.missingMinutes > 0));
});

test('damaged saved data loads safely', () => {
  assert.deepEqual(normalizeState('nonsense'), emptyState());
  const s = normalizeState({ todos: [{ id: 'a', title: 'x' }, null, 5], settings: { dayStart: '06:00' } });
  assert.equal(s.todos.length, 1);
  assert.equal(s.settings.dayStart, '06:00');
  assert.equal(s.settings.dayEnd, '22:00');
});

test('quick add understands length, priority and day', () => {
  const p = parseTodo('History essay 1h30 !high by fri', MONDAY, { minutes: 30, priority: 'normal' })!;
  assert.equal(p.title, 'History essay');
  assert.equal(p.minutes, 90);
  assert.equal(p.priority, 'high');
  assert.equal(p.due, '2026-12-25');
  const q = parseTodo('Buy milk', MONDAY, { minutes: 15, priority: 'low' })!;
  assert.deepEqual([q.title, q.minutes, q.priority, q.due], ['Buy milk', 15, 'low', null]);
  assert.equal(parseTodo('   ', MONDAY, { minutes: 30, priority: 'normal' }), null);
});

test('calendar export: Google Calendar link and .ics', () => {
  const item = { key: 'x', date: MONDAY, start: at(MONDAY, 16), end: at(MONDAY, 17), title: 'Piano, scales; arpeggios', kind: 'habit' as const, refId: 'p', status: 'planned' as const, blockId: null };
  const link = new URL(googleCalendarLink(item));
  assert.equal(link.hostname, 'calendar.google.com');
  assert.equal(link.searchParams.get('dates'), '20261221T160000Z/20261221T170000Z');
  const ics = toIcs([item, { ...item, key: 'b', kind: 'busy', title: 'School' }], at(MONDAY, 7));
  assert.match(ics, /SUMMARY:Piano\\, scales\\; arpeggios/);
  assert.doesNotMatch(ics, /School/, 'busy times are not exported');
  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'));
});

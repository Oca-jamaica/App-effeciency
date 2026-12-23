import test from 'node:test';
import assert from 'node:assert/strict';
import { localToUtc, utcToLocalMinutes } from '../../../packages/domain/src/index.ts';
import { emptyState, normalizeState, type Goal, type Habit, type State, type Task } from './model.ts';
import {
  completeTask, dismissMissed, logSession, makeUp, markDone, markNotDone, moveTask, notToday, planWeek, replanToday, toggleBlock, weekOf, type PlanItem,
} from './plan.ts';
import { auditDue, auditStats, goalProgress, habitProgress } from './progress.ts';
import { parseEntry } from './quickadd.ts';
import { toIcs } from './ics.ts';

const TZ = 'Europe/London';
const MONDAY = '2026-12-28';
const at = (date: string, h: number, m = 0) => localToUtc(date, h * 60 + m, TZ);
const mins = (i: { start: number; end: number }) => (i.end - i.start) / 60_000;
const created = '2026-12-01T00:00:00Z';
const local = (ms: number) => utcToLocalMinutes(ms, TZ);

const task = (over: Partial<Task> & { id: string; title: string }): Task => ({
  kind: 'task', subject: null, habitId: null, minutes: 60, priority: 'medium', due: null, day: null, at: null, notBefore: null, done: false, doneAt: null, createdAt: created, ...over,
});
const habit = (over: Partial<Habit> & { id: string; name: string }): Habit => ({ minutes: 30, freq: 'days', days: [1, 2, 3, 4, 5], timesPerWeek: 3, when: 'any', at: null, createdAt: created, ...over });
const goal = (over: Partial<Goal> & { id: string; title: string }): Goal => ({ mode: 'weekly', minutes: 120, date: null, days: [], when: 'any', milestones: [], done: false, createdAt: created, ...over });

function student(): State {
  const s = emptyState();
  s.onboarded = true;
  s.commitments.push({ id: 'school', title: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30', date: null, holidayOff: true });
  s.commitments.push({ id: 'football', title: 'Football training', days: [2], from: '18:00', to: '19:30', date: null, holidayOff: false });
  s.habits.push(habit({ id: 'piano', name: 'Piano practice', when: 'afternoon' }));
  s.habits.push(habit({ id: 'gym', name: 'Gym', minutes: 45, freq: 'times', days: [], timesPerWeek: 3 }));
  s.tasks.push(task({ id: 'essay', title: 'History essay', minutes: 150, priority: 'high', due: '2026-12-30' }));
  s.tasks.push(task({ id: 'hw', title: 'Worksheet 4', kind: 'homework', subject: 'Maths', minutes: 45, due: '2026-12-29' }));
  return s;
}

const weekItems = (state: State, now: number, start = weekOf(MONDAY).start): PlanItem[] => planWeek(state, start, now, TZ).days.flatMap((d) => d.items);
const total = (items: PlanItem[], refId: string) => items.filter((i) => i.refId === refId && i.kind !== 'commitment').reduce((s, i) => s + mins(i), 0);
const avoids = (items: PlanItem[]) => {
  for (const i of items.filter((x) => x.kind !== 'commitment')) {
    for (const c of items.filter((x) => x.kind === 'commitment' && x.date === i.date)) assert.ok(i.end <= c.start || i.start >= c.end, `${i.title} on ${i.date} avoids ${c.title}`);
  }
};

test('goals get time wherever the week has room, on the days you allow', () => {
  const s = student();
  s.goals.push(goal({ id: 'spanish', title: 'Spanish', minutes: 120, days: [1, 3, 5] }));
  const now = at(MONDAY, 7);
  const items = weekItems(replanToday(s, now, TZ), now);
  assert.equal(total(items, 'spanish'), 120, 'the weekly time is all planned');
  const days = new Set(items.filter((i) => i.refId === 'spanish').map((i) => i.date));
  assert.deepEqual([...days].sort(), ['2026-12-28', '2026-12-30', '2027-01-01'], 'only on Mon, Wed and Fri');
  avoids(items);
});

test('a test is a goal with a date: study time is spread before it, and the test shows on its day', () => {
  const s = student();
  s.goals.push(goal({ id: 'mtest', title: 'Maths test', mode: 'by-date', minutes: 240, date: '2027-01-01', milestones: [{ id: 'm1', title: 'Past paper', date: '2026-12-30', done: false, doneAt: null }] }));
  const now = at(MONDAY, 7);
  const week = planWeek(replanToday(s, now, TZ), MONDAY, now, TZ);
  const items = week.days.flatMap((d) => d.items);
  assert.equal(total(items, 'mtest'), 240, 'four hours of revision planned');
  assert.ok(items.filter((i) => i.refId === 'mtest').every((i) => i.date < '2027-01-01'), 'all before the test');
  assert.ok(new Set(items.filter((i) => i.refId === 'mtest').map((i) => i.date)).size >= 3, 'spread over several days');
  assert.ok(week.days.find((d) => d.date === '2027-01-01')!.markers.some((m) => m.kind === 'test' && m.title === 'Maths test'));
  assert.ok(week.days.find((d) => d.date === '2026-12-30')!.markers.some((m) => m.kind === 'milestone'));
  const p = goalProgress(s, s.goals[0]!, MONDAY);
  assert.equal(p.daysLeft, 4);
  assert.equal(p.nextMilestone?.title, 'Past paper');
});

test('holidays: school is off and weekend hours apply, other commitments stay', () => {
  const s = student();
  s.holidays.push({ id: 'xmas', name: 'Christmas holidays', from: '2026-12-28', to: '2027-01-03' });
  const now = at(MONDAY, 7);
  const week = planWeek(replanToday(s, now, TZ), MONDAY, now, TZ);
  const fixed = week.days.flatMap((d) => d.items).filter((i) => i.kind === 'commitment');
  assert.deepEqual(fixed.map((i) => i.title), ['Football training'], 'school is off; football (not paused for holidays) stays');
  assert.equal(week.days[0]!.holiday, 'Christmas holidays');
  assert.ok(week.days[0]!.items.filter((i) => i.kind !== 'commitment').every((i) => local(i.start) >= 9 * 60), 'weekend hours (from 9:00) on holiday weekdays');
  assert.ok(week.days[0]!.items.some((i) => i.kind !== 'commitment' && local(i.start) < 15 * 60), 'the daytime is free to use');
});

test('a task can be given a day, or a day and a time; homework is planned before it’s due', () => {
  const s = student();
  s.tasks.push(task({ id: 'cv', title: 'Update CV', minutes: 60, day: '2026-12-31' }));
  s.tasks.push(task({ id: 'call', title: 'Call grandma', minutes: 20, day: '2026-12-29', at: '17:00' }));
  const now = at(MONDAY, 7);
  const items = weekItems(replanToday(s, now, TZ), now);
  assert.deepEqual([...new Set(items.filter((i) => i.refId === 'cv').map((i) => i.date))], ['2026-12-31'], 'only on its day');
  const call = items.filter((i) => i.refId === 'call');
  assert.deepEqual(call.map((i) => [i.date, local(i.start), mins(i)]), [['2026-12-29', 17 * 60, 20]], 'at its time');
  for (const i of items.filter((x) => x.date === '2026-12-29' && x.refId !== 'call' && x.kind !== 'commitment')) assert.ok(i.end <= call[0]!.start || i.start >= call[0]!.end, `${i.title} avoids the set time`);
  const hw = items.filter((i) => i.refId === 'hw');
  assert.equal(total(items, 'hw'), 45);
  assert.ok(hw.every((i) => i.date <= '2026-12-29') && hw[0]!.kind === 'homework', 'before it’s due, shown as homework');
  avoids(items);
});

test('a set-time task for today becomes a fixed slot; if missed, it’s planned again later', () => {
  const s = student();
  s.tasks.push(task({ id: 'call', title: 'Call grandma', minutes: 20, day: MONDAY, at: '16:00' }));
  let state = replanToday(s, at(MONDAY, 7), TZ);
  const slot = state.blocks.find((b) => b.refId === 'call')!;
  assert.ok(slot.fixed && local(slot.start) === 16 * 60);
  assert.deepEqual(replanToday(state, at(MONDAY, 12), TZ).blocks.find((b) => b.refId === 'call'), slot, 'never moved by re-planning');
  state = replanToday(state, at(MONDAY, 17), TZ);
  assert.equal(state.blocks.find((b) => b.id === slot.id)!.status, 'missed');
  assert.ok(state.blocks.some((b) => b.refId === 'call' && b.status === 'planned' && b.start >= at(MONDAY, 17)), 'rescheduled later today');
});

test('missed work is rescheduled; a missed habit can be made up', () => {
  let state = replanToday(student(), at(MONDAY, 7), TZ);
  const piano = state.blocks.find((b) => b.refId === 'piano' && b.date === MONDAY)!;
  const essay = state.blocks.find((b) => b.refId === 'essay' && b.date === MONDAY)!;
  state = replanToday(state, Math.max(piano.end, essay.end) + 60_000, TZ);
  assert.equal(state.blocks.find((b) => b.id === essay.id)!.status, 'missed');
  const later = weekItems(state, Math.max(piano.end, essay.end) + 60_000).filter((i) => i.refId === 'essay' && i.status !== 'missed');
  assert.equal(later.reduce((m, i) => m + mins(i), 0), 150, 'the essay’s full time is planned again');
  const now = Math.max(piano.end, essay.end) + 60_000;
  state = makeUp(state, piano.id, now, TZ);
  const mk = state.tasks.find((t) => t.kind === 'makeup')!;
  assert.equal(mk.habitId, 'piano');
  assert.ok(state.blocks.find((b) => b.id === piano.id)!.handled);
  assert.ok(weekItems(state, now).some((i) => i.refId === mk.id), 'the make-up session is planned');
  const mkBlock = state.blocks.find((b) => b.refId === mk.id);
  if (mkBlock) {
    state = markDone(state, mkBlock.id, now, TZ);
    assert.ok(state.logs.some((l) => l.refType === 'habit' && l.refId === 'piano'), 'making it up counts for the habit');
  }
  assert.ok(dismissMissed(state, essay.id).blocks.find((b) => b.id === essay.id)!.handled);
});

test('notes and real times are kept when things are done', () => {
  const now = at(MONDAY, 16);
  let state = replanToday(student(), now, TZ);
  const gym = state.blocks.find((b) => b.refId === 'gym' && b.date === MONDAY)!;
  state = markDone(state, gym.id, now, TZ, { minutes: 70, note: 'Bench 60kg 3×8, squats 80kg' });
  const log = state.logs.find((l) => l.blockId === gym.id)!;
  assert.deepEqual([log.minutes, log.note], [70, 'Bench 60kg 3×8, squats 80kg']);
  state = markNotDone(state, gym.id, now, TZ);
  assert.ok(!state.logs.some((l) => l.blockId === gym.id), 'unticking removes the record');
  state = logSession(state, { refType: 'habit', refId: 'gym', date: MONDAY, minutes: 90, note: 'Football match — worked on first touch' }, now, TZ);
  assert.equal(habitProgress(state, state.habits[1]!, MONDAY).weekDone, 1);
  state = completeTask(state, 'hw', now, TZ, { minutes: 50, note: 'Questions 1–12' });
  assert.ok(state.tasks.find((t) => t.id === 'hw')!.done);
  assert.equal(state.logs.find((l) => l.refId === 'hw')!.note, 'Questions 1–12');
  state = completeTask(state, 'hw', now, TZ);
  assert.ok(!state.tasks.find((t) => t.id === 'hw')!.done && !state.logs.some((l) => l.refId === 'hw'), 'and can be undone');
  const essayBlocks = state.blocks.filter((b) => b.refId === 'essay' && b.date === MONDAY);
  for (const b of essayBlocks) state = markDone(state, b.id, now, TZ);
  const doneSoFar = state.logs.filter((l) => l.refId === 'essay').reduce((m, l) => m + l.minutes, 0);
  assert.equal(state.tasks.find((t) => t.id === 'essay')!.done, doneSoFar >= 145, 'a task finishes when its time is done');
});

test('“not today” and moving a task', () => {
  const now = at(MONDAY, 15, 45);
  let state = replanToday(student(), now, TZ);
  state = notToday(state, { refType: 'task', refId: 'essay' }, now, TZ);
  assert.equal(state.tasks.find((t) => t.id === 'essay')!.notBefore, '2026-12-29');
  assert.ok(!weekItems(state, now).some((i) => i.refId === 'essay' && i.date === MONDAY && i.status !== 'done'));
  state = notToday(state, { refType: 'habit', refId: 'piano' }, now, TZ);
  assert.ok(!weekItems(state, now).some((i) => i.refId === 'piano' && i.date === MONDAY), 'habit skipped today');
  state = moveTask(state, 'hw', '2026-12-29', '19:45', now, TZ);
  const hw = weekItems(state, now).filter((i) => i.refId === 'hw');
  assert.deepEqual(hw.map((i) => [i.date, local(i.start)]), [['2026-12-29', 19 * 60 + 45]]);
});

test('habit progress: this week, streaks, consistency and a four-week grid', () => {
  const s = student();
  for (const d of ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18', '2026-12-21', '2026-12-22', '2026-12-28']) {
    s.logs.push({ id: `l${d}`, refType: 'habit', refId: 'piano', date: d, minutes: 30, note: '', blockId: null, createdAt: `${d}T17:00:00Z` });
  }
  const p = habitProgress(s, s.habits[0]!, MONDAY);
  assert.equal(p.weekDone, 1);
  assert.equal(p.weekTarget, 5);
  assert.equal(p.grid.length, 28);
  assert.equal(p.grid.find((g) => g.date === '2026-12-23')!.mark, 'missed');
  assert.equal(p.grid.find((g) => g.date === '2026-12-27')!.mark, 'off', 'Sunday isn’t a piano day');
  assert.equal(p.grid.find((g) => g.date === '2026-12-29')!.mark, 'future');
  assert.ok(p.rate !== null && p.rate > 0 && p.rate < 1);
});

test('the monthly audit adds up the month and is suggested at the month’s end', () => {
  const s = student();
  s.logs.push({ id: 'a', refType: 'habit', refId: 'piano', date: '2026-12-01', minutes: 30, note: '', blockId: null, createdAt: created });
  s.logs.push({ id: 'b', refType: 'task', refId: 'hw', date: '2026-12-02', minutes: 40, note: 'Algebra', blockId: null, createdAt: created });
  s.logs.push({ id: 'c', refType: 'habit', refId: 'gym', date: '2026-12-02', minutes: 60, note: 'Deadlift 100kg', blockId: null, createdAt: created });
  s.tasks = s.tasks.map((t) => (t.id === 'hw' ? { ...t, done: true, doneAt: '2026-12-02T18:00:00Z', due: '2026-12-01' } : t));
  s.blocks.push({ id: 'x', date: '2026-12-03', start: at('2026-12-03', 17), end: at('2026-12-03', 18), kind: 'task', refType: 'task', refId: 'essay', title: 'History essay', status: 'missed' });
  const a = auditStats(s, '2026-12', '2026-12-31');
  assert.equal(a.minutes, 130);
  assert.deepEqual(a.byKind, { tasks: 0, homework: 40, habits: 90, goals: 0, videos: 0 });
  assert.equal(a.homeworkDone, 1);
  assert.equal(a.homeworkLate, 1);
  assert.equal(a.missed, 1);
  assert.ok(a.habits.find((h) => h.name === 'Piano practice')!.expected >= 20);
  assert.deepEqual(a.notes.map((n) => n.note), ['Algebra', 'Deadlift 100kg']);
  assert.equal(auditDue(s, '2026-12-30'), '2026-12', 'at the end of December');
  assert.equal(auditDue(s, '2027-01-03'), '2026-12', 'and early in January');
  assert.equal(auditDue(s, '2026-12-15'), null);
  s.audits.push({ month: '2026-12', wentWell: 'Kept up piano', improve: '', focus: '', savedAt: created });
  assert.equal(auditDue(s, '2026-12-30'), null, 'not once it’s done');
});

test('videos to watch can be given time in the week', () => {
  const s = student();
  s.watch.push({ id: 'v1', title: 'Calculus explained', url: 'https://www.youtube.com/watch?v=x', minutes: 25, plan: true, watched: false, watchedAt: null, createdAt: created });
  s.watch.push({ id: 'v2', title: 'Just saved', url: null, minutes: 10, plan: false, watched: false, watchedAt: null, createdAt: created });
  const now = at(MONDAY, 7);
  const state = replanToday(s, now, TZ);
  const items = weekItems(state, now);
  assert.equal(total(items, 'v1'), 25);
  assert.equal(total(items, 'v2'), 0, 'only when you ask for time for it');
  const v = state.blocks.find((b) => b.refId === 'v1');
  if (v) assert.ok(markDone(state, v.id, now, TZ).watch.find((w) => w.id === 'v1')!.watched);
});

test('preferences shape the plan: session length, daily limit, rest days, focus time', () => {
  const s = student();
  s.prefs.sessionMinutes = 45;
  s.prefs.maxTaskHours = 1;
  s.prefs.restDays = [0, 6];
  s.prefs.focusWhen = 'evening';
  const items = weekItems(replanToday(s, at(MONDAY, 7), TZ), at(MONDAY, 7));
  const work = items.filter((i) => i.kind === 'task' || i.kind === 'homework');
  assert.ok(work.every((i) => mins(i) <= 45), 'no sitting longer than 45 minutes');
  const perDay = new Map<string, number>();
  for (const t of work) perDay.set(t.date, (perDay.get(t.date) ?? 0) + mins(t));
  assert.ok([...perDay.values()].every((m) => m <= 60), 'at most an hour of tasks a day');
  assert.ok(!work.some((t) => t.date === '2027-01-02' || t.date === '2027-01-03'), 'nothing on rest days');
  assert.ok(work.every((t) => local(t.start) >= 17 * 60), 'in the evening, the preferred focus time');
});

test('too much work is reported, not dropped', () => {
  const s = student();
  s.prefs.maxTaskHours = 1;
  s.tasks.push(task({ id: 'big', title: 'Huge project', minutes: 600, due: '2026-12-29' }));
  const now = at(MONDAY, 7);
  const week = planWeek(replanToday(s, now, TZ), MONDAY, now, TZ);
  assert.ok((week.overflow.find((o) => o.refId === 'big')?.missingMinutes ?? 0) >= 480);
});

test('saved data from earlier versions is upgraded', () => {
  const v1 = {
    version: 1,
    todos: [{ id: 'a', title: 'Essay', minutes: 60, priority: 'normal', due: null, done: false, doneAt: null, createdAt: created }],
    habits: [{ id: 'p', name: 'Piano', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'any', createdAt: created }],
    goals: [{ id: 'g', title: 'Spanish', minutesPerWeek: 120, createdAt: created }],
    busy: [{ id: 'b', label: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30' }],
    settings: { dayStart: '07:30', dayEnd: '21:00', maxHoursPerDay: 4, freeMinutes: 60, setupDone: true },
    blocks: [], habitDone: [`p|${MONDAY}`],
  };
  const s1 = normalizeState(v1);
  assert.equal(s1.version, 3);
  assert.deepEqual(s1.goals.map((g) => [g.title, g.mode, g.minutes]), [['Spanish', 'weekly', 120]], 'weekly goals are goals again');
  assert.deepEqual(s1.habits.map((h) => [h.name, h.freq]), [['Piano', 'days']]);
  assert.deepEqual(s1.logs.map((l) => [l.refId, l.date]), [['p', MONDAY]]);
  assert.ok(s1.commitments[0]!.holidayOff);

  const v2 = {
    version: 2,
    tasks: [{ id: 't', title: 'CV', minutes: 30, priority: 'medium', due: null, notBefore: null, done: false, doneAt: null, createdAt: created }],
    habits: [{ id: 'gym', name: 'Gym', minutes: 45, days: [], timesPerWeek: 3, when: 'any', createdAt: created }],
    commitments: [{ id: 'c', title: 'Dentist', from: '16:00', to: '17:00', days: [], date: '2026-12-31' }],
    prefs: { weekdayHours: { start: '08:00', end: '22:00' }, maxTaskHours: 2 },
    blocks: [{ id: 'b1', date: MONDAY, start: at(MONDAY, 16), end: at(MONDAY, 16, 45), kind: 'habit', refType: 'habit', refId: 'gym', title: 'Gym', status: 'done' }],
    habitLog: [`gym|${MONDAY}|done`, `gym|2026-12-29|skipped`],
    onboarded: true,
  };
  const s2 = normalizeState(v2);
  assert.equal(s2.tasks[0]!.kind, 'task');
  assert.deepEqual(s2.habits.map((h) => [h.freq, h.timesPerWeek]), [['times', 3]]);
  assert.equal(s2.logs.length, 1, 'one record for the done gym session (not two)');
  assert.equal(s2.logs[0]!.blockId, 'b1');
  assert.deepEqual(s2.skips, ['gym|2026-12-29']);
  assert.equal(s2.prefs.maxTaskHours, 2);
  assert.deepEqual(normalizeState('nonsense'), emptyState());
});

test('the add box: tasks, set days, homework, appointments and videos', () => {
  const d = { minutes: 30, priority: 'medium' as const };
  const p = parseEntry('History essay 1h30 !high by fri', MONDAY, d)!;
  assert.deepEqual(p.kind === 'task' && [p.title, p.minutes, p.priority, p.due, p.day], ['History essay', 90, 'high', '2027-01-01', null]);
  const on = parseEntry('Revise vectors 45m on wed', MONDAY, d)!;
  assert.deepEqual(on.kind === 'task' && [on.title, on.day, on.due], ['Revise vectors', '2026-12-30', null]);
  const hw = parseEntry('Worksheet 4 30m #maths', MONDAY, d)!;
  assert.deepEqual(hw.kind === 'homework' && [hw.title, hw.subject, hw.due, hw.minutes], ['Worksheet 4', 'Maths', '2026-12-29', 30]);
  const c = parseEntry('Dentist thu 4pm', MONDAY, d)!;
  assert.deepEqual(c.kind === 'commitment' && [c.title, c.date, c.from, c.to], ['Dentist', '2026-12-31', '16:00', '17:00']);
  const timed = parseEntry('Call grandma tue 5pm 20m', MONDAY, { ...d, type: 'task' })!;
  assert.deepEqual(timed.kind === 'task' && [timed.day, timed.at, timed.minutes], ['2026-12-29', '17:00', 20], 'a task at a set time when you pick Task');
  const v = parseEntry('https://www.youtube.com/watch?v=abc Calculus explained 25m', MONDAY, d)!;
  assert.deepEqual(v.kind === 'watch' && [v.title, v.url, v.minutes], ['Calculus explained', 'https://www.youtube.com/watch?v=abc', 25]);
  assert.equal(parseEntry('   ', MONDAY, d), null);
});

test('calendar file export', () => {
  const item: PlanItem = { key: 'x', date: MONDAY, start: at(MONDAY, 16), end: at(MONDAY, 17), title: 'Piano, scales; arpeggios', kind: 'habit', refType: 'habit', refId: 'p', status: 'planned', blockId: null, reason: '', fixed: false };
  const ics = toIcs([item, { ...item, key: 'b', kind: 'commitment', title: 'School' }], at(MONDAY, 7));
  assert.match(ics, /SUMMARY:Piano\\, scales\\; arpeggios/);
  assert.doesNotMatch(ics, /School/);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { localToUtc } from '@ascend/domain';
import { openMemoryDb } from '../../data/nodeDriver.ts';
import { migrateLocalSchema } from '../../data/localSchema.ts';
import { Store } from '../../data/store.ts';
import type { Task } from '../../data/types.ts';
import { ValidationError } from '../../data/validation.ts';
import { planAhead, replanDay } from '../planner/schedule.ts';
import { addAvailability } from '../settings/repo.ts';
import { addWeekGoal, addWeekHabit, listWeekGoals, plannedMinutesByTask, weekRange } from './repo.ts';

const TZ = 'Europe/London';
const MONDAY = '2026-11-30';

async function setup() {
  const db = openMemoryDb();
  await migrateLocalSchema(db);
  const now = localToUtc(MONDAY, 6 * 60 + 30, TZ);
  const store = new Store({ db, userId: randomUUID(), newId: randomUUID, now: () => new Date(now) });
  await store.insert('profiles', { timezone: TZ, week_starts_on: 1 });
  await store.insert('user_preferences', {
    theme: 'system', day_start: '07:00', day_end: '22:00', default_task_minutes: 30, max_focus_minutes_per_day: 360,
    max_block_minutes: 90, break_after_minutes: 90, break_minutes: 15, buffer_minutes: 10, min_free_minutes_per_day: 120,
    schedule_inbox_with_deadline: true, ai_enabled: false, ai_auto_apply_low_risk: false, ai_daily_briefing: true,
    ai_access_journal: false, ai_access_decisions: false, ai_access_notes: true, ai_access_memory: true, ai_access_sleep: false,
    max_notifications_per_day: 8, notify_block_start: false,
  });
  return { store, now };
}

test('Plan my week: habits and weekly goals go straight into the planner, spread over the week', async () => {
  const { store, now } = await setup();
  const week = weekRange('this', MONDAY);
  assert.deepEqual(week, { start: MONDAY, end: '2026-12-06' });
  await addAvailability(store, { kind: 'no_scheduling', label: 'School', weekdays: [1, 2, 3, 4, 5], start_time: '08:30', end_time: '15:30' });
  const read = await addWeekHabit(store, { name: 'Read', often: 'daily', minutes: 20 }, MONDAY);
  const gym = await addWeekHabit(store, { name: 'Gym', often: '3x', minutes: 60 }, MONDAY);
  const maths = await addWeekGoal(store, { title: 'Revise for my maths test', minutes: 180, by: week.end, week }, MONDAY);
  const essay = await addWeekGoal(store, { title: 'Finish history essay', minutes: 120, by: '2026-12-02', week }, MONDAY);
  assert.deepEqual((await listWeekGoals(store, week)).map((g) => g.title), ['Revise for my maths test', 'Finish history essay']);

  await replanDay(store, MONDAY, now); // what the app does for today
  const days = await planAhead(store, MONDAY, week.end, now);
  const planned = plannedMinutesByTask(days);
  assert.equal(planned.get(maths.id), 180, 'the whole weekly goal is planned, once');
  assert.equal(planned.get(essay.id), 120, 'the essay is fully planned before Wednesday');
  const mathsDays = days.filter((d) => d.plan.blocks.some((b) => b.taskId === maths.id)).length;
  assert.ok(mathsDays >= 5, `maths is spread over the week (${mathsDays} days)`);
  const essayAfterDeadline = days.filter((d) => d.date > '2026-12-02' && d.plan.blocks.some((b) => b.taskId === essay.id));
  assert.equal(essayAfterDeadline.length, 0, 'nothing planned after a goal’s deadline');
  assert.equal(days.filter((d) => d.plan.blocks.some((b) => b.habitId === read.id)).length, 7, 'a daily habit every day');
  assert.equal(days.filter((d) => d.plan.blocks.some((b) => b.habitId === gym.id)).length, 3, 'three gym sessions');
  // School is respected on every weekday.
  for (const d of days) {
    for (const b of d.plan.blocks) {
      const s = localToUtc(d.date, 8 * 60 + 30, TZ);
      const e = localToUtc(d.date, 15 * 60 + 30, TZ);
      const weekday = new Date(`${d.date}T12:00:00Z`).getUTCDay();
      if (weekday >= 1 && weekday <= 5) assert.ok(b.end <= s || b.start >= e, `${b.title} on ${d.date} avoids school`);
    }
  }
});

test('next week’s goals wait for next week; invalid days are refused', async () => {
  const { store, now } = await setup();
  const next = weekRange('next', MONDAY);
  const g = await addWeekGoal(store, { title: 'Start the project', minutes: 120, by: next.end, week: next }, MONDAY);
  assert.equal((await store.get<Task>('tasks', g.id))!.do_date, next.start);
  const days = await planAhead(store, MONDAY, next.end, now);
  assert.equal(days.filter((d) => d.date < next.start).some((d) => d.plan.blocks.some((b) => b.taskId === g.id)), false);
  assert.equal(plannedMinutesByTask(days).get(g.id), 120);
  await assert.rejects(addWeekGoal(store, { title: 'Too late', minutes: 60, by: '2026-11-29', week: weekRange('this', MONDAY) }, MONDAY), ValidationError);
});

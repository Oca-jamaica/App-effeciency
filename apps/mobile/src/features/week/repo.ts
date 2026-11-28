/**
 * Plan my week: the simple way in. Habits and this week's goals become ordinary habits and tasks that
 * the scheduler plans automatically; a weekly goal is a task whose time is spread over the days left.
 */
import { addDays, startOfWeek, type PlanResult } from '@ascend/domain';
import type { Store } from '../../data/store.ts';
import type { Habit, Task } from '../../data/types.ts';
import { ValidationError } from '../../data/validation.ts';
import { createHabit, type HabitInput } from '../habits/repo.ts';
import { createTask } from '../tasks/repo.ts';

export type WeekKey = 'this' | 'next';

export function weekRange(which: WeekKey, today: string, weekStartsOn = 1): { start: string; end: string } {
  const thisStart = startOfWeek(today, weekStartsOn);
  const start = which === 'this' ? thisStart : addDays(thisStart, 7);
  return { start, end: addDays(start, 6) };
}

export type HowOften = 'daily' | 'weekdays' | '3x' | '2x' | 'weekends';
export const HOW_OFTEN: { value: HowOften; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: '3x', label: '3× a week' },
  { value: '2x', label: '2× a week' },
  { value: 'weekends', label: 'Weekends' },
];
export const HABIT_LENGTHS = [10, 20, 30, 45, 60];
export const GOAL_TIMES = [30, 60, 120, 180, 300, 480];
export const HABIT_IDEAS: { name: string; often: HowOften; minutes: number }[] = [
  { name: 'Read', often: 'daily', minutes: 20 },
  { name: 'Gym', often: '3x', minutes: 60 },
  { name: 'Revise', often: 'weekdays', minutes: 45 },
  { name: 'Walk', often: 'daily', minutes: 30 },
  { name: 'Stretch', often: 'daily', minutes: 10 },
];

export function habitFrequency(often: HowOften): Pick<HabitInput, 'frequency_kind' | 'days_of_week' | 'times_per_period'> {
  switch (often) {
    case 'daily': return { frequency_kind: 'daily', days_of_week: null, times_per_period: null };
    case 'weekdays': return { frequency_kind: 'weekdays', days_of_week: [1, 2, 3, 4, 5], times_per_period: null };
    case 'weekends': return { frequency_kind: 'weekdays', days_of_week: [0, 6], times_per_period: null };
    case '3x': return { frequency_kind: 'times_per_week', days_of_week: null, times_per_period: 3 };
    case '2x': return { frequency_kind: 'times_per_week', days_of_week: null, times_per_period: 2 };
  }
}

export async function addWeekHabit(store: Store, input: { name: string; often: HowOften; minutes: number }, today: string): Promise<Habit> {
  return createHabit(store, { name: input.name, ...habitFrequency(input.often), duration_minutes: input.minutes, start_date: today });
}

/**
 * Adds a goal for the week: `minutes` of work, spread evenly until `by` (a day in that week). A goal for
 * next week doesn't start before the week does.
 */
export async function addWeekGoal(store: Store, input: { title: string; minutes: number; by: string; week: { start: string; end: string } }, today: string): Promise<Task> {
  if (input.by < input.week.start || input.by > input.week.end) throw new ValidationError({ by: 'Choose a day in that week' });
  if (input.by < today) throw new ValidationError({ by: 'That day has already passed' });
  return createTask(store, {
    title: input.title,
    status: 'planned',
    priority: 2,
    due_date: input.by,
    do_date: input.week.start > today ? input.week.start : null,
    estimated_minutes: input.minutes,
    splittable: true,
    spread_until_due: true,
  });
}

/** The week's goals: spread-out tasks due inside it (cancelled ones excluded). */
export async function listWeekGoals(store: Store, week: { start: string; end: string }): Promise<Task[]> {
  return store.list<Task>('tasks', {
    where: "spread_until_due = 1 AND status != 'cancelled' AND due_date >= ? AND due_date <= ?",
    params: [week.start, week.end],
    orderBy: 'created_at',
  });
}

/** Minutes each task gets across a multi-day plan (today's plan and the preview of later days). */
export function plannedMinutesByTask(days: readonly { plan: PlanResult }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { plan } of days) {
    for (const b of [...plan.blocks, ...plan.kept.filter((k) => k.status === 'planned' || k.status === 'in_progress')]) {
      if (b.taskId) out.set(b.taskId, (out.get(b.taskId) ?? 0) + Math.round((b.end - b.start) / 60_000));
    }
  }
  return out;
}

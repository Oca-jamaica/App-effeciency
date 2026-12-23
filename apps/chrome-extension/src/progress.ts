/** Progress for habits and goals, and the monthly audit — all worked out from what you've logged. */
import { addDays, consistency, daysInMonth, diffDays, enumerateDates, runs, weekday } from '../../../packages/domain/src/index.ts';
import type { Goal, Habit, Log, RefType, State } from './model.ts';
import { goalNeed, habitEntries, habitRule, habitStatusOn, loggedMinutes, weekOf } from './plan.ts';

export type DayMark = 'done' | 'missed' | 'skipped' | 'off' | 'future';

export interface HabitProgress {
  weekDone: number;
  weekTarget: number;
  /** Share of planned sessions done in the last 30 days (null before there's anything to measure). */
  rate: number | null;
  streak: number;
  best: number;
  streakUnit: 'days' | 'weeks';
  /** The last four weeks, Monday first, one mark per day. */
  grid: { date: string; mark: DayMark }[];
}

const isScheduled = (h: Habit, date: string) => h.freq === 'days' && h.days.includes(weekday(date));

export function habitProgress(state: State, h: Habit, today: string): HabitProgress {
  const entries = habitEntries(state, h.id);
  const rule = habitRule(h);
  const week = weekOf(today);
  const weekDone = enumerateDates(week.start, week.end).filter((d) => habitStatusOn(state, h.id, d) === 'done').length;
  const weekTarget = h.freq === 'days' ? h.days.length : h.timesPerWeek;
  const r = runs(rule, entries, today, 1);
  const c = consistency(rule, entries, today, 30);
  const start = addDays(week.start, -21);
  const grid = enumerateDates(start, week.end).map((date) => {
    const status = habitStatusOn(state, h.id, date);
    const mark: DayMark = status === 'done' ? 'done' : status === 'skipped' ? 'skipped' : date > today ? 'future' : date < today && isScheduled(h, date) && date >= rule.startDate ? 'missed' : 'off';
    return { date, mark };
  });
  return { weekDone, weekTarget, rate: c.rate, streak: r.current, best: r.best, streakUnit: r.unit === 'weeks' ? 'weeks' : 'days', grid };
}

export interface GoalProgress {
  /** This week's (weekly) or the whole goal's (by a date) time. */
  done: number;
  target: number;
  /** Days left before the test or deadline (by a date). */
  daysLeft: number | null;
  /** Minutes logged in each of the last four weeks, oldest first. */
  weeks: { start: string; minutes: number }[];
  nextMilestone: { title: string; date: string | null } | null;
  milestonesDone: number;
}

export function goalProgress(state: State, g: Goal, today: string): GoalProgress {
  const need = goalNeed(state, g, today);
  const done = g.mode === 'weekly' ? loggedMinutes(state, 'goal', g.id, weekOf(today).start, weekOf(today).end) : loggedMinutes(state, 'goal', g.id);
  const thisWeek = weekOf(today).start;
  const weeks = [3, 2, 1, 0].map((n) => {
    const start = addDays(thisWeek, -7 * n);
    return { start, minutes: loggedMinutes(state, 'goal', g.id, start, addDays(start, 6)) };
  });
  const open = g.milestones.filter((m) => !m.done).sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'));
  return {
    done: need ? need.done : done,
    target: g.minutes,
    daysLeft: g.mode === 'by-date' && g.date ? Math.max(0, diffDays(today, g.date)) : null,
    weeks,
    nextMilestone: open[0] ? { title: open[0].title, date: open[0].date } : null,
    milestonesDone: g.milestones.filter((m) => m.done).length,
  };
}

/** Everything logged for something, newest first (for its history and notes). */
export function historyOf(state: State, refType: RefType, refId: string): Log[] {
  return state.logs.filter((l) => l.refType === refType && l.refId === refId).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

// ───────────────────────────── monthly audit ─────────────────────────────

export interface AuditStats {
  month: string;
  from: string;
  to: string;
  /** The month isn't over yet: the numbers so far. */
  partial: boolean;
  minutes: number;
  byKind: { tasks: number; homework: number; habits: number; goals: number; videos: number };
  tasksDone: number;
  homeworkDone: number;
  homeworkLate: number;
  missed: number;
  habits: { name: string; done: number; expected: number }[];
  goals: { title: string; minutes: number; target: number | null }[];
  milestones: string[];
  videos: number;
  bestDay: string | null;
  activeDays: number;
  notes: { date: string; title: string; note: string }[];
}

export const monthOf = (date: string) => date.slice(0, 7);
export const monthName = (month: string, opts: Intl.DateTimeFormatOptions = { month: 'long', year: 'numeric' }) => new Date(`${month}-15T12:00:00`).toLocaleDateString(undefined, opts);
export function addMonth(month: string, n: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function titleOf(state: State, l: Log): string {
  if (l.refType === 'task') return state.tasks.find((t) => t.id === l.refId)?.title ?? 'Task';
  if (l.refType === 'habit') return state.habits.find((h) => h.id === l.refId)?.name ?? 'Habit';
  if (l.refType === 'goal') return state.goals.find((g) => g.id === l.refId)?.title ?? 'Goal';
  return state.watch.find((w) => w.id === l.refId)?.title ?? 'Video';
}

export function auditStats(state: State, month: string, today: string): AuditStats {
  const from = `${month}-01`;
  const monthEnd = addDays(from, daysInMonth(from) - 1);
  const to = monthEnd < today ? monthEnd : today;
  const inMonth = (d: string | null | undefined) => !!d && d >= from && d <= to;
  const logs = state.logs.filter((l) => inMonth(l.date));
  const kindOf = (l: Log) => (l.refType === 'task' ? (state.tasks.find((t) => t.id === l.refId)?.kind === 'homework' ? 'homework' : 'tasks') : l.refType === 'habit' ? 'habits' : l.refType === 'goal' ? 'goals' : 'videos');
  const byKind = { tasks: 0, homework: 0, habits: 0, goals: 0, videos: 0 };
  for (const l of logs) byKind[kindOf(l)] += l.minutes;
  const doneTasks = state.tasks.filter((t) => t.done && inMonth(t.doneAt?.slice(0, 10)));
  const homework = doneTasks.filter((t) => t.kind === 'homework');
  const days = to >= from ? enumerateDates(from, to) : [];
  const habits = state.habits.map((h) => {
    const start = habitRule(h).startDate;
    const active = days.filter((d) => d >= start && !state.skips.includes(`${h.id}|${d}`));
    const expected = h.freq === 'days' ? active.filter((d) => h.days.includes(weekday(d))).length : Math.round((h.timesPerWeek * active.length) / 7);
    return { name: h.name, done: new Set(logs.filter((l) => l.refType === 'habit' && l.refId === h.id).map((l) => l.date)).size, expected };
  });
  const goals = state.goals
    .map((g) => {
      const since = days.filter((d) => d >= g.createdAt.slice(0, 10) && (!g.date || d <= g.date)).length;
      return { title: g.title, minutes: logs.filter((l) => l.refType === 'goal' && l.refId === g.id).reduce((m, l) => m + l.minutes, 0), target: g.mode === 'weekly' ? Math.round((g.minutes * since) / 7) : null };
    })
    .filter((g) => g.minutes > 0 || g.target);
  const perWeekday = new Map<number, number>();
  for (const l of logs) perWeekday.set(weekday(l.date), (perWeekday.get(weekday(l.date)) ?? 0) + l.minutes);
  const best = [...perWeekday].sort((a, b) => b[1] - a[1])[0];
  return {
    month, from, to, partial: monthEnd >= today,
    minutes: logs.reduce((m, l) => m + l.minutes, 0),
    byKind,
    tasksDone: doneTasks.length - homework.length,
    homeworkDone: homework.length,
    homeworkLate: homework.filter((t) => t.due && t.doneAt!.slice(0, 10) > t.due).length,
    missed: state.blocks.filter((b) => inMonth(b.date) && b.status === 'missed' && b.refType).length,
    habits: habits.filter((h) => h.expected > 0 || h.done > 0),
    goals,
    milestones: state.goals.flatMap((g) => g.milestones.filter((m) => m.done && inMonth(m.doneAt?.slice(0, 10))).map((m) => `${g.title}: ${m.title}`)),
    videos: state.watch.filter((w) => w.watched && inMonth(w.watchedAt?.slice(0, 10))).length,
    bestDay: best ? new Date(2024, 0, 7 + best[0]).toLocaleDateString(undefined, { weekday: 'long' }) : null,
    activeDays: new Set(logs.map((l) => l.date)).size,
    notes: logs.filter((l) => l.note).sort((a, b) => b.date.localeCompare(a.date)).slice(0, 6).map((l) => ({ date: l.date, title: titleOf(state, l), note: l.note })),
  };
}

/** Which month's audit to suggest: at the very end of a month, that month; early in a month, the last one. */
export function auditDue(state: State, today: string): string | null {
  const day = Number(today.slice(8, 10));
  const left = daysInMonth(today) - day;
  const month = left <= 2 ? monthOf(today) : day <= 7 ? addMonth(monthOf(today), -1) : null;
  if (!month || state.audits.some((a) => a.month === month)) return null;
  // Only when there's something to look back on.
  return state.logs.some((l) => monthOf(l.date) === month) ? month : null;
}

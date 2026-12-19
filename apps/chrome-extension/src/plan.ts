/**
 * Turns the to-do list, weekly habits, goals and busy times into a week of plans, using the same
 * scheduler as the ASCEND app. Today's plan is saved (so it stays put as the day goes on); later days
 * are a preview that updates whenever something changes.
 */
import {
  DEFAULT_SCHEDULER_PREFS, addDays, advanceCarry, applyCarry, emptyCarry, enumerateDates, isHabitDue, isReplaceable, localToUtc, parseTime,
  planDay, startOfWeek, utcToLocalDate, weekday,
  type AvailabilityWindow, type ExistingBlock, type HabitRule, type PlanCarry, type PlanInput, type PlannedBlock, type PlanResult,
  type SchedulableHabit, type SchedulableTask,
} from '../../../packages/domain/src/index.ts';
import type { Busy, Habit, RefType, SavedBlock, State } from './model.ts';

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const dateOf = (ms: number, tz: string): string => utcToLocalDate(ms, tz);
export function weekOf(date: string): { start: string; end: string } {
  const start = startOfWeek(date, 1);
  return { start, end: addDays(start, 6) };
}

const PRIORITY_NUM = { high: 1, normal: 3, low: 4 } as const;
const minutesOf = (b: { start: number; end: number }) => Math.round((b.end - b.start) / 60_000);

// The scheduler sees to-dos as "t:<id>", a goal's time in one week as "g:<goalId>:<weekStart>" and habits as "h:<id>".
function refOf(b: { taskId: string | null; habitId: string | null }): { refType: RefType | null; refId: string | null } {
  if (b.habitId?.startsWith('h:')) return { refType: 'habit', refId: b.habitId.slice(2) };
  if (b.taskId?.startsWith('t:')) return { refType: 'todo', refId: b.taskId.slice(2) };
  if (b.taskId?.startsWith('g:')) return { refType: 'goal', refId: b.taskId.split(':')[1] ?? null };
  return { refType: null, refId: null };
}

function schedulerIds(b: SavedBlock): { taskId: string | null; habitId: string | null } {
  if (b.refType === 'habit') return { taskId: null, habitId: `h:${b.refId}` };
  if (b.refType === 'todo') return { taskId: `t:${b.refId}`, habitId: null };
  if (b.refType === 'goal') return { taskId: `g:${b.refId}:${weekOf(b.date).start}`, habitId: null };
  return { taskId: null, habitId: null };
}

function toExisting(b: SavedBlock): ExistingBlock {
  return { id: b.id, start: b.start, end: b.end, kind: b.kind, ...schedulerIds(b), title: b.title, origin: 'auto', isLocked: false, status: b.status };
}

function toSaved(p: PlannedBlock, date: string): SavedBlock {
  return { id: `${date}_${p.key}`.replace(/[^a-zA-Z0-9_:.-]/g, '_'), date, start: p.start, end: p.end, kind: p.kind, ...refOf(p), title: p.title, status: 'planned' };
}

export function habitRule(h: Habit): HabitRule {
  const created = h.createdAt.slice(0, 10);
  return {
    frequencyKind: h.days.length ? 'weekdays' : 'times_per_week',
    daysOfWeek: h.days.length ? h.days : null,
    timesPerPeriod: h.days.length ? null : h.timesPerWeek ?? 1,
    intervalDays: null,
    // Counted from the start of the week it was added, so a habit added on Wednesday still applies this week.
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(created) ? startOfWeek(created, 1) : '2000-01-03',
    endDate: null,
    status: 'active',
    pausedUntil: null,
  };
}

function habitLog(state: State, habitId: string): { logDate: string; status: 'done' }[] {
  const out = new Set<string>();
  for (const k of state.habitDone) if (k.startsWith(`${habitId}|`)) out.add(k.slice(habitId.length + 1));
  for (const b of state.blocks) if (b.refType === 'habit' && b.refId === habitId && b.status === 'done') out.add(b.date);
  return [...out].map((logDate) => ({ logDate, status: 'done' as const }));
}

export function isHabitDoneOn(state: State, habitId: string, date: string): boolean {
  return state.habitDone.includes(`${habitId}|${date}`) || state.blocks.some((b) => b.refType === 'habit' && b.refId === habitId && b.date === date && b.status === 'done');
}

/** Minutes already done for each to-do, and for each goal within the given week. */
export function doneMinutes(state: State, week: { start: string; end: string }): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of state.blocks) {
    if (b.status !== 'done' || !b.refId) continue;
    if (b.refType === 'todo') out.set(`t:${b.refId}`, (out.get(`t:${b.refId}`) ?? 0) + minutesOf(b));
    if (b.refType === 'goal' && b.date >= week.start && b.date <= week.end) out.set(`g:${b.refId}`, (out.get(`g:${b.refId}`) ?? 0) + minutesOf(b));
  }
  return out;
}

export function busyWindows(busy: readonly Busy[]): AvailabilityWindow[] {
  return busy.flatMap((b) => b.days.map((day) => ({ weekday: day, startMinutes: parseTime(b.from), endMinutes: parseTime(b.to), kind: 'no_scheduling' as const })));
}

export function buildInput(state: State, date: string, now: number, tz: string, carry?: PlanCarry): PlanInput {
  const s = state.settings;
  const week = weekOf(date);
  const done = doneMinutes(state, week);
  const tasks: SchedulableTask[] = [
    ...state.todos
      .filter((t) => !t.done)
      .map((t) => ({
        id: `t:${t.id}`, title: t.title, priority: PRIORITY_NUM[t.priority], status: 'planned' as const, dueDate: t.due, doDate: null,
        estimatedMinutes: t.minutes, recordedMinutes: done.get(`t:${t.id}`) ?? 0, splittable: t.minutes > 60, minChunkMinutes: 25,
        preferredWindow: 'any' as const, goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: t.createdAt,
      })),
    ...state.goals.map((g) => ({
      id: `g:${g.id}:${week.start}`, title: g.title, priority: 3, status: 'planned' as const, dueDate: week.end, doDate: null,
      estimatedMinutes: g.minutesPerWeek, recordedMinutes: done.get(`g:${g.id}`) ?? 0, splittable: true, minChunkMinutes: 30,
      // Goals prefer the afternoon (after school or work) when there's room, but go wherever time is free.
      preferredWindow: 'afternoon' as const, goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: g.createdAt, spreadUntilDue: true,
    })),
  ];
  const habits: SchedulableHabit[] = state.habits
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => {
      const assumed = (carry?.habitDates.get(`h:${h.id}`) ?? []).map((logDate) => ({ logDate, status: 'done' as const }));
      return isHabitDue(habitRule(h), date, [...habitLog(state, h.id), ...assumed], 1);
    })
    .map(({ h, i }) => ({ id: `h:${h.id}`, name: h.name, durationMinutes: h.minutes, preferredWindow: h.when, preferredTimeMinutes: null, rank: String(i).padStart(4, '0') }));
  const today = dateOf(now, tz);
  return {
    date,
    timeZone: tz,
    now,
    prefs: {
      ...DEFAULT_SCHEDULER_PREFS,
      dayStartMinutes: parseTime(s.dayStart),
      dayEndMinutes: parseTime(s.dayEnd),
      maxFocusMinutesPerDay: Math.round(s.maxHoursPerDay * 60),
      minFreeMinutesPerDay: s.freeMinutes,
    },
    windows: busyWindows(state.busy),
    events: [],
    blocks: date === today ? state.blocks.filter((b) => b.date === today).map(toExisting) : [],
    tasks,
    habits,
    horizonDays: 7,
  };
}

/**
 * Re-plans today and returns the new state. Done and missed blocks, and anything already in the past,
 * stay as they are; the rest of the day is filled with what still needs doing. Old days are tidied away.
 */
export function replanToday(state: State, now: number, tz: string): State {
  const today = dateOf(now, tz);
  const blocks = state.blocks
    .filter((b) => b.date >= addDays(today, -28))
    .map((b): SavedBlock => (b.status === 'planned' && b.kind !== 'break' && (b.date < today || b.end <= now) ? { ...b, status: 'missed' } : b));
  const next: State = { ...state, blocks };
  const plan = planDay(buildInput(next, today, now, tz));
  const kept = blocks.filter((b) => b.date === today && !isReplaceable(toExisting(b), now));
  return { ...next, blocks: [...blocks.filter((b) => b.date !== today), ...kept, ...plan.blocks.map((p) => toSaved(p, today))] };
}

export type ItemKind = 'todo' | 'habit' | 'goal' | 'busy';

export interface PlanItem {
  key: string;
  date: string;
  start: number;
  end: number;
  title: string;
  kind: ItemKind;
  refId: string | null;
  /** planned (saved for today), preview (a later day), done or missed. */
  status: 'planned' | 'preview' | 'done' | 'missed';
  blockId: string | null;
}

export interface WeekPlan {
  start: string;
  end: string;
  days: { date: string; items: PlanItem[] }[];
  /** Work that doesn't fit this week (or before its deadline). */
  overflow: { title: string; kind: 'todo' | 'goal'; refId: string; missingMinutes: number }[];
}

/** The whole week: saved blocks up to today, the scheduler's preview after, plus busy times. */
export function planWeek(state: State, weekStart: string, now: number, tz: string): WeekPlan {
  const today = dateOf(now, tz);
  const end = addDays(weekStart, 6);
  const ahead = new Map<string, PlanResult>();
  if (end > today) {
    let carry = emptyCarry();
    for (const d of enumerateDates(today, end)) {
      const plan = planDay(applyCarry(buildInput(state, d, now, tz, carry), carry));
      carry = advanceCarry(carry, d, plan);
      ahead.set(d, plan);
    }
  }
  const days = enumerateDates(weekStart, end).map((date) => {
    const wd = weekday(date);
    const items: PlanItem[] = state.busy
      .filter((b) => b.days.includes(wd))
      .map((b) => ({
        key: `busy:${b.id}:${date}`, date, start: localToUtc(date, parseTime(b.from), tz), end: localToUtc(date, parseTime(b.to), tz),
        title: b.label, kind: 'busy' as const, refId: b.id, status: 'planned' as const, blockId: null,
      }));
    if (date <= today) {
      for (const b of state.blocks) {
        if (b.date !== date || b.kind === 'break' || !b.refType) continue;
        items.push({ key: b.id, date, start: b.start, end: b.end, title: b.title, kind: b.refType, refId: b.refId, status: b.status, blockId: b.id });
      }
    } else {
      for (const p of ahead.get(date)?.blocks ?? []) {
        if (p.kind === 'break') continue;
        const ref = refOf(p);
        if (!ref.refType) continue;
        items.push({ key: `${date}_${p.key}`, date, start: p.start, end: p.end, title: p.title, kind: ref.refType, refId: ref.refId, status: 'preview', blockId: null });
      }
    }
    items.sort((a, b) => a.start - b.start || a.end - b.end);
    return { date, items };
  });

  // What doesn't fit: goals short of their weekly time, and to-dos due this week that aren't fully planned.
  const week = { start: weekStart, end };
  const done = doneMinutes(state, week);
  const plannedFrom = new Map<string, number>();
  for (const d of days) for (const i of d.items) if (i.refId && i.date >= today && (i.status === 'planned' || i.status === 'preview')) plannedFrom.set(`${i.kind}:${i.refId}`, (plannedFrom.get(`${i.kind}:${i.refId}`) ?? 0) + minutesOf(i));
  const overflow: WeekPlan['overflow'] = [];
  if (end >= today) {
    for (const g of state.goals) {
      const missing = g.minutesPerWeek - (done.get(`g:${g.id}`) ?? 0) - (plannedFrom.get(`goal:${g.id}`) ?? 0);
      if (missing > 5) overflow.push({ title: g.title, kind: 'goal', refId: g.id, missingMinutes: missing });
    }
    for (const t of state.todos) {
      if (t.done) continue;
      const dueThisWeek = t.due !== null && t.due <= end;
      const missing = t.minutes - (done.get(`t:${t.id}`) ?? 0) - (plannedFrom.get(`todo:${t.id}`) ?? 0);
      if (missing > 5 && (dueThisWeek || weekStart <= today)) overflow.push({ title: t.title, kind: 'todo', refId: t.id, missingMinutes: missing });
    }
  }
  return { start: weekStart, end, days, overflow };
}

/** The first time a to-do is planned from now on, across this week and next. */
export function nextSlotFor(weeks: readonly WeekPlan[], todoId: string, now: number): PlanItem | null {
  for (const w of weeks) for (const d of w.days) for (const i of d.items) if (i.kind === 'todo' && i.refId === todoId && i.end > now && i.status !== 'done' && i.status !== 'missed') return i;
  return null;
}

/** Marks a saved block done or not done, keeping habits and to-dos in step. */
export function toggleBlock(state: State, blockId: string, now: number, tz: string): State {
  const b = state.blocks.find((x) => x.id === blockId);
  if (!b) return state;
  const doneNow = b.status !== 'done';
  const status: SavedBlock['status'] = doneNow ? 'done' : b.end <= now ? 'missed' : 'planned';
  let next: State = { ...state, blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, status } : x)) };
  if (b.refType === 'habit' && b.refId) {
    const key = `${b.refId}|${b.date}`;
    next = { ...next, habitDone: doneNow ? [...new Set([...next.habitDone, key])] : next.habitDone.filter((k) => k !== key) };
  }
  if (b.refType === 'todo' && b.refId) {
    const todo = next.todos.find((t) => t.id === b.refId);
    if (todo) {
      const spent = doneMinutes(next, weekOf(b.date)).get(`t:${todo.id}`) ?? 0;
      const finished = doneNow && spent >= todo.minutes - 5;
      if (finished !== todo.done) next = { ...next, todos: next.todos.map((t) => (t.id === todo.id ? { ...t, done: finished, doneAt: finished ? new Date(now).toISOString() : null } : t)) };
    }
  }
  return replanToday(next, now, tz);
}

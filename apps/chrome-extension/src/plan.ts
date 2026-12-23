/**
 * Works out the timetable. Tasks, habits, commitments and preferences go in; a realistic week comes out,
 * using the same scheduler as the ASCEND app. Today's plan is saved so it stays put as the day goes on;
 * later days are a preview that updates whenever something changes.
 */
import {
  DEFAULT_SCHEDULER_PREFS, addDays, advanceCarry, applyCarry, emptyCarry, enumerateDates, isHabitDue, isReplaceable, localToUtc, parseTime,
  planDay, startOfWeek, utcToLocalDate, weekday,
  type ExistingBlock, type FixedEvent, type HabitRule, type PlanCarry, type PlanInput, type PlannedBlock, type PlanResult,
  type SchedulableHabit, type SchedulableTask,
} from '../../../packages/domain/src/index.ts';
import type { Habit, Hours, RefType, SavedBlock, State } from './model.ts';

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const dateOf = (ms: number, tz: string): string => utcToLocalDate(ms, tz);
export function weekOf(date: string): { start: string; end: string } {
  const start = startOfWeek(date, 1);
  return { start, end: addDays(start, 6) };
}
export const minutesOf = (b: { start: number; end: number }): number => Math.round((b.end - b.start) / 60_000);

const PRIORITY_NUM = { high: 1, medium: 3, low: 4 } as const;
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;
export const hoursFor = (state: State, date: string): Hours => (isWeekend(date) ? state.prefs.weekendHours : state.prefs.weekdayHours);

// The scheduler sees tasks as "t:<id>" and habits as "h:<id>".
function refOf(b: { taskId: string | null; habitId: string | null }): { refType: RefType | null; refId: string | null } {
  if (b.habitId?.startsWith('h:')) return { refType: 'habit', refId: b.habitId.slice(2) };
  if (b.taskId?.startsWith('t:')) return { refType: 'task', refId: b.taskId.slice(2) };
  return { refType: null, refId: null };
}

function toExisting(b: SavedBlock): ExistingBlock {
  return {
    id: b.id, start: b.start, end: b.end, kind: b.kind,
    taskId: b.refType === 'task' ? `t:${b.refId}` : null, habitId: b.refType === 'habit' ? `h:${b.refId}` : null,
    title: b.title, origin: 'auto', isLocked: false, status: b.status,
  };
}

/** The scheduler's reasons ("P1 · due in 2 days · in your afternoon"), in plain words. */
export function friendlyReason(reason: string): string {
  return reason
    .split(' · ')
    .map((part) =>
      part === 'P1' ? 'High priority' : part === 'P2' ? 'High priority' : part === 'P3' ? 'Medium priority' : part === 'P4' ? 'Low priority'
        : part === 'Habit due today' ? 'Due today'
        : part.replace(/^in your (morning|afternoon|evening)$/, 'in your preferred $1'))
    .filter((p) => !/^Goal #/.test(p))
    .map((p, i, all) => (i === all.length - 1 && !/(preferred|slot|planned for today)/.test(all.join(' ')) ? `${p} · earliest free time that fits` : p))
    .join(' · ')
    .replace('in the first free slot', 'earliest free time that fits');
}

function toSaved(p: PlannedBlock, date: string): SavedBlock {
  return { id: `${date}_${p.key}`.replace(/[^a-zA-Z0-9_:.-]/g, '_'), date, start: p.start, end: p.end, kind: p.kind, ...refOf(p), title: p.title, status: 'planned', reason: friendlyReason(p.reason) };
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

function habitEntries(state: State, habitId: string): { logDate: string; status: 'done' | 'skipped' }[] {
  const out = new Map<string, 'done' | 'skipped'>();
  for (const k of state.habitLog) {
    const [id, d, status] = k.split('|');
    if (id === habitId && d && (status === 'done' || status === 'skipped')) out.set(d, status);
  }
  for (const b of state.blocks) if (b.refType === 'habit' && b.refId === habitId && b.status === 'done') out.set(b.date, 'done');
  return [...out].map(([logDate, status]) => ({ logDate, status }));
}

export function habitStatusOn(state: State, habitId: string, date: string): 'done' | 'skipped' | null {
  return habitEntries(state, habitId).find((e) => e.logDate === date)?.status ?? null;
}

/** Minutes already done for each task. */
export function doneMinutes(state: State): Map<string, number> {
  const out = new Map<string, number>();
  for (const b of state.blocks) if (b.status === 'done' && b.refType === 'task' && b.refId) out.set(b.refId, (out.get(b.refId) ?? 0) + minutesOf(b));
  return out;
}

/** Commitments on a date, as instants. */
export function commitmentsOn(state: State, date: string, tz: string): FixedEvent[] {
  const wd = weekday(date);
  return state.commitments
    .filter((c) => (c.date ? c.date === date : c.days.includes(wd)))
    .map((c) => ({ id: `c:${c.id}:${date}`, title: c.title, start: localToUtc(date, parseTime(c.from), tz), end: localToUtc(date, parseTime(c.to), tz), busy: true, kind: 'commitment' }));
}

export function buildInput(state: State, date: string, now: number, tz: string, carry?: PlanCarry): PlanInput {
  const p = state.prefs;
  const hours = hoursFor(state, date);
  const done = doneMinutes(state);
  const tasks: SchedulableTask[] = state.tasks
    .filter((t) => !t.done)
    .map((t) => ({
      id: `t:${t.id}`, title: t.title, priority: PRIORITY_NUM[t.priority], status: 'planned' as const, dueDate: t.due, doDate: t.notBefore,
      estimatedMinutes: t.minutes, recordedMinutes: done.get(t.id) ?? 0, splittable: t.minutes > p.sessionMinutes, minChunkMinutes: 25,
      preferredWindow: p.focusWhen, goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: t.createdAt,
    }));
  const habits: SchedulableHabit[] = state.habits
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => {
      const assumed = (carry?.habitDates.get(`h:${h.id}`) ?? []).map((logDate) => ({ logDate, status: 'done' as const }));
      return isHabitDue(habitRule(h), date, [...habitEntries(state, h.id), ...assumed], 1);
    })
    .map(({ h, i }) => ({ id: `h:${h.id}`, name: h.name, durationMinutes: h.minutes, preferredWindow: h.when, preferredTimeMinutes: null, rank: String(i).padStart(4, '0') }));
  const events = enumerateDates(date, addDays(date, 7)).flatMap((d) => commitmentsOn(state, d, tz));
  return {
    date,
    timeZone: tz,
    now,
    prefs: {
      ...DEFAULT_SCHEDULER_PREFS,
      dayStartMinutes: parseTime(hours.start),
      dayEndMinutes: parseTime(hours.end),
      defaultTaskMinutes: 30,
      maxFocusMinutesPerDay: p.restDays.includes(weekday(date)) ? 0 : Math.round(p.maxTaskHours * 60),
      maxBlockMinutes: p.sessionMinutes,
      breakAfterMinutes: Math.max(p.sessionMinutes, 25),
      breakMinutes: p.breakMinutes,
      bufferMinutes: p.bufferMinutes,
      minFreeMinutesPerDay: p.freeMinutes,
    },
    windows: [],
    events,
    blocks: date === dateOf(now, tz) ? state.blocks.filter((b) => b.date === date).map(toExisting) : [],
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
    .filter((b) => b.date >= addDays(today, -35))
    .map((b): SavedBlock => (b.status === 'planned' && b.kind !== 'break' && (b.date < today || b.end <= now) ? { ...b, status: 'missed' } : b));
  const next: State = { ...state, blocks };
  const plan = planDay(buildInput(next, today, now, tz));
  const kept = blocks.filter((b) => b.date === today && !isReplaceable(toExisting(b), now));
  return { ...next, blocks: [...blocks.filter((b) => b.date !== today), ...kept, ...plan.blocks.map((p) => toSaved(p, today))] };
}

export type ItemKind = 'task' | 'habit' | 'commitment';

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
  reason: string;
}

export interface DayPlan {
  date: string;
  items: PlanItem[];
  /** Hours in the planning day (from your preferences), in minutes. */
  dayMinutes: number;
}

export interface WeekPlan {
  start: string;
  end: string;
  days: DayPlan[];
  /** Work that doesn't fit before its deadline, or this week at all. */
  overflow: { title: string; refId: string; missingMinutes: number; due: string | null }[];
}

/** The whole week: saved blocks up to today, the scheduler's preview after, and commitments. */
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
  const days: DayPlan[] = enumerateDates(weekStart, end).map((date) => {
    const items: PlanItem[] = commitmentsOn(state, date, tz).map((e) => ({
      key: e.id, date, start: e.start, end: e.end, title: e.title, kind: 'commitment' as const, refId: e.id.split(':')[1] ?? null, status: 'planned' as const, blockId: null, reason: 'Fixed commitment',
    }));
    if (date <= today) {
      for (const b of state.blocks) {
        if (b.date !== date || b.kind === 'break' || !b.refType) continue;
        items.push({ key: b.id, date, start: b.start, end: b.end, title: b.title, kind: b.refType, refId: b.refId, status: b.status, blockId: b.id, reason: b.reason ?? '' });
      }
    } else {
      for (const p of ahead.get(date)?.blocks ?? []) {
        if (p.kind === 'break') continue;
        const ref = refOf(p);
        if (!ref.refType) continue;
        items.push({ key: `${date}_${p.key}`, date, start: p.start, end: p.end, title: p.title, kind: ref.refType, refId: ref.refId, status: 'preview', blockId: null, reason: friendlyReason(p.reason) });
      }
    }
    items.sort((a, b) => a.start - b.start || a.end - b.end);
    const h = hoursFor(state, date);
    return { date, items, dayMinutes: parseTime(h.end) - parseTime(h.start) };
  });

  // What doesn't fit: tasks due by the end of this week (or with no deadline, in the current week) that
  // aren't fully planned before their deadline.
  const done = doneMinutes(state);
  const planned = new Map<string, number>();
  for (const d of days) for (const i of d.items) if (i.kind === 'task' && i.refId && i.date >= today && (i.status === 'planned' || i.status === 'preview') && (!dueOf(state, i.refId) || i.date <= dueOf(state, i.refId)!)) planned.set(i.refId, (planned.get(i.refId) ?? 0) + minutesOf(i));
  const overflow: WeekPlan['overflow'] = [];
  if (end >= today) {
    for (const t of state.tasks) {
      if (t.done || (t.notBefore && t.notBefore > end)) continue;
      const relevant = t.due ? t.due <= end : weekStart <= today;
      const missing = t.minutes - (done.get(t.id) ?? 0) - (planned.get(t.id) ?? 0);
      if (relevant && missing > 5) overflow.push({ title: t.title, refId: t.id, missingMinutes: missing, due: t.due });
    }
  }
  return { start: weekStart, end, days, overflow };
}

const dueOf = (state: State, taskId: string) => state.tasks.find((t) => t.id === taskId)?.due ?? null;

/** The first time a task is planned from now on, across the weeks given. */
export function nextSlotFor(weeks: readonly WeekPlan[], taskId: string, now: number): PlanItem | null {
  for (const w of weeks) for (const d of w.days) for (const i of d.items) if (i.kind === 'task' && i.refId === taskId && i.end > now && (i.status === 'planned' || i.status === 'preview')) return i;
  return null;
}

/** Marks a saved block done or not done, keeping habits and tasks in step. */
export function toggleBlock(state: State, blockId: string, now: number, tz: string): State {
  const b = state.blocks.find((x) => x.id === blockId);
  if (!b) return state;
  const doneNow = b.status !== 'done';
  const status: SavedBlock['status'] = doneNow ? 'done' : b.end <= now ? 'missed' : 'planned';
  let next: State = { ...state, blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, status } : x)) };
  if (b.refType === 'habit' && b.refId) next = setHabitMark(next, b.refId, b.date, doneNow ? 'done' : null);
  if (b.refType === 'task' && b.refId) {
    const task = next.tasks.find((t) => t.id === b.refId);
    if (task) {
      const spent = doneMinutes(next).get(task.id) ?? 0;
      const finished = doneNow ? spent >= task.minutes - 5 : false;
      if (finished !== task.done) next = { ...next, tasks: next.tasks.map((t) => (t.id === task.id ? { ...t, done: finished, doneAt: finished ? new Date(now).toISOString() : null } : t)) };
    }
  }
  return replanToday(next, now, tz);
}

export function setHabitMark(state: State, habitId: string, date: string, mark: 'done' | 'skipped' | null): State {
  const rest = state.habitLog.filter((k) => !k.startsWith(`${habitId}|${date}|`));
  return { ...state, habitLog: mark ? [...rest, `${habitId}|${date}|${mark}`] : rest };
}

/** "Not today": a task moves to tomorrow or later; a habit is skipped today (a weekly-count habit finds another day). */
export function notToday(state: State, item: Pick<PlanItem, 'kind' | 'refId' | 'blockId'>, now: number, tz: string): State {
  const today = dateOf(now, tz);
  let next = state;
  if (item.kind === 'task' && item.refId) {
    next = { ...next, tasks: next.tasks.map((t) => (t.id === item.refId ? { ...t, notBefore: addDays(today, 1) } : t)) };
  }
  if (item.kind === 'habit' && item.refId) next = setHabitMark(next, item.refId, today, 'skipped');
  // Today's open slots for it go; done ones stay as a record.
  next = { ...next, blocks: next.blocks.filter((b) => !(b.date === today && b.refId === item.refId && b.status === 'planned')) };
  return replanToday(next, now, tz);
}

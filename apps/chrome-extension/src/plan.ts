/**
 * Works out the timetable. Tasks, homework, goals, habits, videos to watch, commitments, holidays and
 * preferences go in; a realistic week comes out, using the same scheduler as the ASCEND app. Today's plan
 * is saved so it stays put as the day goes on; later days are a preview that updates whenever anything changes.
 */
import {
  DEFAULT_SCHEDULER_PREFS, addDays, advanceCarry, applyCarry, emptyCarry, enumerateDates, isHabitDue, isReplaceable, localToUtc, parseTime,
  planDay, startOfWeek, utcToLocalDate, weekday,
  type ExistingBlock, type FixedEvent, type HabitRule, type PlanCarry, type PlanInput, type PlannedBlock, type PlanResult,
  type SchedulableHabit, type SchedulableTask,
} from '../../../packages/domain/src/index.ts';
import { uid, type Goal, type Habit, type Holiday, type Hours, type Log, type RefType, type SavedBlock, type State, type Task } from './model.ts';

export const localTimeZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
export const dateOf = (ms: number, tz: string): string => utcToLocalDate(ms, tz);
export function weekOf(date: string): { start: string; end: string } {
  const start = startOfWeek(date, 1);
  return { start, end: addDays(start, 6) };
}
export const minutesOf = (b: { start: number; end: number }): number => Math.round((b.end - b.start) / 60_000);

const PRIORITY_NUM = { high: 1, medium: 3, low: 4 } as const;

export function holidayOn(state: State, date: string): Holiday | null {
  return state.holidays.find((h) => h.from <= date && date <= h.to) ?? null;
}
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;
/** Weekend hours apply at weekends and on holidays. */
export const hoursFor = (state: State, date: string): Hours => (isWeekend(date) || holidayOn(state, date) ? state.prefs.weekendHours : state.prefs.weekdayHours);
const isRestDay = (state: State, date: string) => state.prefs.restDays.includes(weekday(date));

// ───────────────────────────── ids the scheduler sees ─────────────────────────────
// Tasks "t:<id>", habits "h:<id>", goals "g:<id>:<weekStart>" (weekly) or "g:<id>" (by a date), videos "w:<id>".

function refOf(b: { taskId: string | null; habitId: string | null }): { refType: RefType | null; refId: string | null } {
  if (b.habitId?.startsWith('h:')) return { refType: 'habit', refId: b.habitId.slice(2) };
  const t = b.taskId ?? '';
  if (t.startsWith('t:')) return { refType: 'task', refId: t.slice(2) };
  if (t.startsWith('g:')) return { refType: 'goal', refId: t.split(':')[1] ?? null };
  if (t.startsWith('w:')) return { refType: 'watch', refId: t.slice(2) };
  return { refType: null, refId: null };
}

function goalTaskId(goal: Goal, date: string): string {
  return goal.mode === 'weekly' ? `g:${goal.id}:${weekOf(date).start}` : `g:${goal.id}`;
}

function toExisting(state: State, b: SavedBlock): ExistingBlock {
  let taskId: string | null = null;
  let habitId: string | null = null;
  if (b.refType === 'habit') habitId = `h:${b.refId}`;
  if (b.refType === 'task') taskId = `t:${b.refId}`;
  if (b.refType === 'watch') taskId = `w:${b.refId}`;
  if (b.refType === 'goal') {
    const g = state.goals.find((x) => x.id === b.refId);
    taskId = g ? goalTaskId(g, b.date) : `g:${b.refId}`;
  }
  return { id: b.id, start: b.start, end: b.end, kind: b.kind, taskId, habitId, title: b.title, origin: b.fixed ? 'manual' : 'auto', isLocked: !!b.fixed, status: b.status };
}

/** The scheduler's reasons ("P1 · due in 2 days · in your afternoon"), in plain words. */
export function friendlyReason(reason: string): string {
  return reason
    .split(' · ')
    .map((part) =>
      part === 'P1' || part === 'P2' ? 'High priority' : part === 'P3' ? 'Medium priority' : part === 'P4' ? 'Low priority'
        : part === 'Habit due today' ? 'Due today'
        : part.replace(/^in your (morning|afternoon|evening)$/, 'in your preferred $1'))
    .filter((p) => !/^Goal #/.test(p))
    .map((p, i, all) => (i === all.length - 1 && !/(preferred|slot|planned for today|in the (morning|afternoon|evening))/.test(all.join(' ')) ? `${p} · earliest free time that fits` : p))
    .join(' · ')
    .replace('in the first free slot', 'earliest free time that fits');
}

function toSaved(p: PlannedBlock, date: string): SavedBlock {
  return { id: `${date}_${p.key}`.replace(/[^a-zA-Z0-9_:.-]/g, '_'), date, start: p.start, end: p.end, kind: p.kind, ...refOf(p), title: p.title, status: 'planned', reason: friendlyReason(p.reason) };
}

// ───────────────────────────── habits ─────────────────────────────

export function habitRule(h: Habit): HabitRule {
  const created = h.createdAt.slice(0, 10);
  return {
    frequencyKind: h.freq === 'days' ? 'weekdays' : 'times_per_week',
    daysOfWeek: h.days.length ? h.days : null,
    timesPerPeriod: h.freq === 'times' ? h.timesPerWeek : null,
    intervalDays: null,
    // Counted from the start of the week it was added, so a habit added on Wednesday still applies this week.
    startDate: /^\d{4}-\d{2}-\d{2}$/.test(created) ? startOfWeek(created, 1) : '2000-01-03',
    endDate: null,
    status: 'active',
    pausedUntil: null,
  };
}

/** Done and skipped days for a habit, for the habit rules (done wins over skipped). */
export function habitEntries(state: State, habitId: string): { logDate: string; status: 'done' | 'skipped' }[] {
  const out = new Map<string, 'done' | 'skipped'>();
  for (const k of state.skips) {
    const [refId, d] = k.split('|');
    if (refId === habitId && d) out.set(d, 'skipped');
  }
  for (const l of state.logs) if (l.refType === 'habit' && l.refId === habitId) out.set(l.date, 'done');
  return [...out].map(([logDate, status]) => ({ logDate, status }));
}

export function habitStatusOn(state: State, habitId: string, date: string): 'done' | 'skipped' | null {
  if (state.logs.some((l) => l.refType === 'habit' && l.refId === habitId && l.date === date)) return 'done';
  return state.skips.includes(`${habitId}|${date}`) ? 'skipped' : null;
}

const skipped = (state: State, refId: string, date: string) => state.skips.includes(`${refId}|${date}`);

// ───────────────────────────── time done ─────────────────────────────

/** Minutes logged for something, optionally between two dates (inclusive). */
export function loggedMinutes(state: State, refType: RefType, refId: string, from?: string, to?: string): number {
  let m = 0;
  for (const l of state.logs) if (l.refType === refType && l.refId === refId && (!from || l.date >= from) && (!to || l.date <= to)) m += l.minutes;
  return m;
}

/** How much a goal needs in the period containing `date`, and how much is done. */
export function goalNeed(state: State, goal: Goal, date: string): { target: number; done: number; due: string } | null {
  if (goal.done) return null;
  if (goal.mode === 'weekly') {
    if (goal.date && date > goal.date) return null;
    const w = weekOf(date);
    const due = goal.date && goal.date < w.end ? goal.date : w.end;
    return { target: goal.minutes, done: loggedMinutes(state, 'goal', goal.id, w.start, w.end), due };
  }
  if (!goal.date || date >= goal.date) return null;
  // Study before the day of the test or deadline.
  return { target: goal.minutes, done: loggedMinutes(state, 'goal', goal.id), due: addDays(goal.date, -1) };
}

const goalAllowedOn = (state: State, goal: Goal, date: string) => (!goal.days.length || goal.days.includes(weekday(date))) && !isRestDay(state, date) && !skipped(state, goal.id, date);

// ───────────────────────────── commitments & set times ─────────────────────────────

/** Commitments on a date, as instants (weekly ones that pause for holidays are left out on holidays). */
export function commitmentsOn(state: State, date: string, tz: string): FixedEvent[] {
  const wd = weekday(date);
  const holiday = !!holidayOn(state, date);
  return state.commitments
    .filter((c) => (c.date ? c.date === date : c.days.includes(wd) && !(holiday && c.holidayOff)))
    .map((c) => ({ id: `c:${c.id}:${date}`, title: c.title, start: localToUtc(date, parseTime(c.from), tz), end: localToUtc(date, parseTime(c.to), tz), busy: true, kind: 'commitment' }));
}

/** Tasks you've given a day and a time: they happen then, and everything else plans around them. */
function fixedTasksOn(state: State, date: string): Task[] {
  return state.tasks.filter((t) => !t.done && t.day === date && t.at);
}

const fixedBlockId = (date: string, t: Task) => `${date}_fixed_${t.id}_${t.at!.replace(':', '')}`;

function fixedEvents(state: State, date: string, tz: string): FixedEvent[] {
  return fixedTasksOn(state, date).map((t) => {
    const start = localToUtc(date, parseTime(t.at!), tz);
    return { id: `f:${t.id}`, title: t.title, start, end: start + t.minutes * 60_000, busy: true, kind: 'task' };
  });
}

// ───────────────────────────── the scheduler's input for a day ─────────────────────────────

export function buildInput(state: State, date: string, now: number, tz: string, carry?: PlanCarry): PlanInput {
  const p = state.prefs;
  const hours = hoursFor(state, date);
  const today = dateOf(now, tz);
  const todaysBlocks = date === today ? state.blocks.filter((b) => b.date === date) : [];
  const tasks: SchedulableTask[] = [];
  for (const t of state.tasks) {
    if (t.done) continue;
    let doDate = t.notBefore;
    let dueDate = t.due;
    if (t.day && t.at && t.day >= today) {
      // A set time: a fixed slot on its day (and assumed to happen there when looking ahead), unless
      // today's slot was missed, in which case it's planned again later today or as soon as possible.
      if (date < t.day || t.day > today) continue;
      const slot = state.blocks.find((b) => b.fixed && b.date === today && b.refId === t.id);
      if (!slot || slot.status !== 'missed') continue;
    }
    if (t.day) {
      doDate = doDate && doDate > t.day ? doDate : t.day;
      dueDate = dueDate && dueDate < t.day ? dueDate : t.day;
    }
    tasks.push({
      id: `t:${t.id}`, title: t.title, priority: PRIORITY_NUM[t.priority], status: 'planned', dueDate, doDate,
      estimatedMinutes: t.minutes, recordedMinutes: loggedMinutes(state, 'task', t.id), splittable: t.minutes > p.sessionMinutes, minChunkMinutes: 25,
      preferredWindow: p.focusWhen, goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: t.createdAt,
    });
  }
  for (const g of state.goals) {
    const need = goalNeed(state, g, date);
    if (!need || need.due < date || !goalAllowedOn(state, g, date)) continue;
    const usable = enumerateDates(date, need.due).filter((d) => goalAllowedOn(state, g, d)).length;
    tasks.push({
      id: goalTaskId(g, date), title: g.title, priority: g.mode === 'by-date' ? 2 : 3, status: 'planned', dueDate: need.due, doDate: null,
      estimatedMinutes: need.target, recordedMinutes: need.done, splittable: true, minChunkMinutes: 30,
      preferredWindow: g.when === 'any' ? p.focusWhen : g.when, goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: g.createdAt,
      spreadUntilDue: true, spreadDays: usable,
    });
  }
  for (const w of state.watch) {
    if (!w.plan || w.watched || skipped(state, w.id, date)) continue;
    tasks.push({
      id: `w:${w.id}`, title: w.title, priority: 4, status: 'planned', dueDate: null, doDate: null, estimatedMinutes: w.minutes,
      recordedMinutes: loggedMinutes(state, 'watch', w.id), splittable: false, minChunkMinutes: w.minutes, preferredWindow: 'evening',
      goalRank: null, milestoneDeadline: null, contextWindow: null, createdAt: w.createdAt,
    });
  }
  const habits: SchedulableHabit[] = state.habits
    .map((h, i) => ({ h, i }))
    .filter(({ h }) => {
      const assumed = (carry?.habitDates.get(`h:${h.id}`) ?? []).map((logDate) => ({ logDate, status: 'done' as const }));
      return isHabitDue(habitRule(h), date, [...habitEntries(state, h.id), ...assumed], 1);
    })
    .map(({ h, i }) => ({ id: `h:${h.id}`, name: h.name, durationMinutes: h.minutes, preferredWindow: h.when, preferredTimeMinutes: h.at ? parseTime(h.at) : null, rank: String(i).padStart(4, '0') }));
  const events: FixedEvent[] = [];
  for (const d of enumerateDates(date, addDays(date, 7))) {
    events.push(...commitmentsOn(state, d, tz));
    // Today's set-time tasks are saved slots (below); other days' are fixed events to plan around.
    if (d !== today) events.push(...fixedEvents(state, d, tz));
  }
  return {
    date,
    timeZone: tz,
    now,
    prefs: {
      ...DEFAULT_SCHEDULER_PREFS,
      dayStartMinutes: parseTime(hours.start),
      dayEndMinutes: parseTime(hours.end),
      defaultTaskMinutes: 30,
      maxFocusMinutesPerDay: isRestDay(state, date) ? 0 : Math.round(p.maxTaskHours * 60),
      maxBlockMinutes: p.sessionMinutes,
      breakAfterMinutes: Math.max(p.sessionMinutes, 25),
      breakMinutes: p.breakMinutes,
      bufferMinutes: p.bufferMinutes,
      minFreeMinutesPerDay: p.freeMinutes,
    },
    windows: [],
    events,
    blocks: todaysBlocks.map((b) => toExisting(state, b)),
    tasks,
    habits,
    horizonDays: 7,
  };
}

// ───────────────────────────── today ─────────────────────────────

/**
 * Re-plans today and returns the new state. Done and missed slots, set times and anything already in the
 * past stay as they are; the rest of the day is filled with what still needs doing. Anything missed is
 * planned again at the next free time. Old days are tidied away.
 */
export function replanToday(state: State, now: number, tz: string): State {
  const today = dateOf(now, tz);
  let blocks = state.blocks
    .filter((b) => b.date >= addDays(today, -62))
    .map((b): SavedBlock => (b.status === 'planned' && b.kind !== 'break' && (b.date < today || b.end <= now) ? { ...b, status: 'missed' } : b));
  // Set-time tasks for today become fixed slots; slots for tasks that changed or went are removed.
  const fixedToday = fixedTasksOn(state, today);
  blocks = blocks.filter((b) => !(b.fixed && b.date === today && b.status === 'planned' && !fixedToday.some((t) => fixedBlockId(today, t) === b.id)));
  for (const t of fixedToday) {
    const id = fixedBlockId(today, t);
    if (blocks.some((b) => b.id === id)) continue;
    const start = localToUtc(today, parseTime(t.at!), tz);
    const end = start + t.minutes * 60_000;
    blocks.push({ id, date: today, start, end, kind: 'task', refType: 'task', refId: t.id, title: t.title, status: end <= now ? 'missed' : 'planned', reason: 'At the time you set', fixed: true });
  }
  const next: State = { ...state, blocks };
  const plan = planDay(buildInput(next, today, now, tz));
  const kept = blocks.filter((b) => b.date === today && !isReplaceable(toExisting(next, b), now));
  return { ...next, blocks: [...blocks.filter((b) => b.date !== today), ...kept, ...plan.blocks.map((p) => toSaved(p, today))] };
}

// ───────────────────────────── the week ─────────────────────────────

export type ItemKind = 'task' | 'homework' | 'habit' | 'goal' | 'watch' | 'commitment';

export interface PlanItem {
  key: string;
  date: string;
  start: number;
  end: number;
  title: string;
  kind: ItemKind;
  refType: RefType | null;
  refId: string | null;
  /** planned (saved for today), preview (a later day), done or missed. */
  status: 'planned' | 'preview' | 'done' | 'missed';
  blockId: string | null;
  reason: string;
  fixed: boolean;
}

export interface Marker {
  kind: 'holiday' | 'test' | 'milestone' | 'due';
  title: string;
  refId: string;
}

export interface DayPlan {
  date: string;
  items: PlanItem[];
  markers: Marker[];
  holiday: string | null;
  /** Hours in the planning day (from your preferences), in minutes. */
  dayMinutes: number;
}

export interface WeekPlan {
  start: string;
  end: string;
  days: DayPlan[];
  /** Work that doesn't fit before its deadline, or this week at all. */
  overflow: { title: string; refType: 'task' | 'goal'; refId: string; missingMinutes: number; due: string | null }[];
}

function itemKind(state: State, refType: RefType, refId: string | null): ItemKind {
  if (refType !== 'task') return refType;
  const kind = state.tasks.find((t) => t.id === refId)?.kind;
  return kind === 'homework' ? 'homework' : kind === 'makeup' ? 'habit' : 'task';
}

export function markersOn(state: State, date: string): Marker[] {
  const out: Marker[] = [];
  const hol = holidayOn(state, date);
  if (hol) out.push({ kind: 'holiday', title: hol.name, refId: hol.id });
  for (const g of state.goals) {
    if (g.mode === 'by-date' && g.date === date && !g.done) out.push({ kind: 'test', title: g.title, refId: g.id });
    for (const m of g.milestones) if (m.date === date && !m.done) out.push({ kind: 'milestone', title: `${g.title}: ${m.title}`, refId: g.id });
  }
  for (const t of state.tasks) if (!t.done && t.due === date && t.kind !== 'makeup') out.push({ kind: 'due', title: t.title, refId: t.id });
  return out;
}

/** The whole week: saved slots up to today, the scheduler's preview after, commitments and markers. */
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
      key: e.id, date, start: e.start, end: e.end, title: e.title, kind: 'commitment' as const, refType: null, refId: e.id.split(':')[1] ?? null,
      status: 'planned' as const, blockId: null, reason: 'Fixed commitment', fixed: true,
    }));
    if (date <= today) {
      for (const b of state.blocks) {
        if (b.date !== date || b.kind === 'break' || !b.refType) continue;
        items.push({ key: b.id, date, start: b.start, end: b.end, title: b.title, kind: itemKind(state, b.refType, b.refId), refType: b.refType, refId: b.refId, status: b.status, blockId: b.id, reason: b.reason ?? '', fixed: !!b.fixed });
      }
    } else {
      for (const p of ahead.get(date)?.blocks ?? []) {
        if (p.kind === 'break') continue;
        const ref = refOf(p);
        if (!ref.refType) continue;
        items.push({ key: `${date}_${p.key}`, date, start: p.start, end: p.end, title: p.title, kind: itemKind(state, ref.refType, ref.refId), refType: ref.refType, refId: ref.refId, status: 'preview', blockId: null, reason: friendlyReason(p.reason), fixed: false });
      }
      for (const e of fixedEvents(state, date, tz)) {
        const id = e.id.slice(2);
        items.push({ key: e.id, date, start: e.start, end: e.end, title: e.title, kind: itemKind(state, 'task', id), refType: 'task', refId: id, status: 'preview', blockId: null, reason: 'At the time you set', fixed: true });
      }
    }
    items.sort((a, b) => a.start - b.start || a.end - b.end);
    const h = hoursFor(state, date);
    return { date, items, markers: markersOn(state, date), holiday: holidayOn(state, date)?.name ?? null, dayMinutes: parseTime(h.end) - parseTime(h.start) };
  });

  // What doesn't fit: tasks due by the end of this week (or with no deadline, in the current week), and
  // this week's goal time, that aren't fully planned before their deadline.
  const plannedFrom = (refType: RefType, refId: string, until: string) => {
    let m = 0;
    for (const d of days) for (const i of d.items) if (i.refType === refType && i.refId === refId && i.date >= today && i.date <= until && (i.status === 'planned' || i.status === 'preview')) m += minutesOf(i);
    return m;
  };
  const overflow: WeekPlan['overflow'] = [];
  if (end >= today) {
    for (const t of state.tasks) {
      if (t.done || (t.notBefore && t.notBefore > end) || (t.day && t.day > end)) continue;
      const deadline = [t.due, t.day].filter((x): x is string => !!x).sort()[0] ?? null;
      const relevant = deadline ? deadline <= end : weekStart <= today;
      const missing = t.minutes - loggedMinutes(state, 'task', t.id) - plannedFrom('task', t.id, deadline && deadline >= today ? deadline : end);
      if (relevant && missing > 5) overflow.push({ title: t.title, refType: 'task', refId: t.id, missingMinutes: missing, due: deadline });
    }
    for (const g of state.goals) {
      const need = goalNeed(state, g, weekStart > today ? weekStart : today);
      if (!need || need.due > end) continue;
      const missing = need.target - need.done - plannedFrom('goal', g.id, need.due);
      if (missing > 5) overflow.push({ title: g.title, refType: 'goal', refId: g.id, missingMinutes: missing, due: need.due });
    }
  }
  return { start: weekStart, end, days, overflow };
}

/** The next time something is planned from now on, across the weeks given. */
export function nextSlotFor(weeks: readonly WeekPlan[], refType: RefType, refId: string, now: number): PlanItem | null {
  for (const w of weeks) for (const d of w.days) for (const i of d.items) if (i.refType === refType && i.refId === refId && i.end > now && (i.status === 'planned' || i.status === 'preview')) return i;
  return null;
}

// ───────────────────────────── doing things ─────────────────────────────

/** A task is finished once the time logged for it covers its length. */
function settleTask(state: State, taskId: string, now: number): State {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return state;
  const finished = loggedMinutes(state, 'task', taskId) >= task.minutes - 5;
  if (finished === task.done) return state;
  return { ...state, tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, done: finished, doneAt: finished ? new Date(now).toISOString() : null } : t)) };
}

/** Marks a planned slot done, with how long it really took and any notes. */
export function markDone(state: State, blockId: string, now: number, tz: string, opts: { minutes?: number; note?: string } = {}): State {
  const b = state.blocks.find((x) => x.id === blockId);
  if (!b || !b.refType || !b.refId) return state;
  const minutes = Math.max(0, Math.round(opts.minutes ?? minutesOf(b)));
  const created = new Date(now).toISOString();
  const logs: Log[] = state.logs.filter((l) => l.blockId !== blockId);
  logs.push({ id: uid(), refType: b.refType, refId: b.refId, date: b.date, minutes, note: (opts.note ?? '').trim(), blockId, createdAt: created });
  let next: State = { ...state, logs, blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, status: 'done' } : x)) };
  if (b.refType === 'task') {
    const task = next.tasks.find((t) => t.id === b.refId);
    // A make-up session also counts for the habit it makes up for.
    if (task?.kind === 'makeup' && task.habitId) next = { ...next, logs: [...next.logs, { id: uid(), refType: 'habit', refId: task.habitId, date: b.date, minutes, note: '', blockId, createdAt: created }] };
    next = settleTask(next, b.refId, now);
  }
  if (b.refType === 'watch') next = { ...next, watch: next.watch.map((w) => (w.id === b.refId ? { ...w, watched: true, watchedAt: created } : w)) };
  return replanToday(next, now, tz);
}

export function markNotDone(state: State, blockId: string, now: number, tz: string): State {
  const b = state.blocks.find((x) => x.id === blockId);
  if (!b) return state;
  let next: State = {
    ...state,
    logs: state.logs.filter((l) => l.blockId !== blockId),
    blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, status: x.end <= now || x.date < dateOf(now, tz) ? 'missed' : 'planned' } : x)),
  };
  if (b.refType === 'task' && b.refId) next = settleTask(next, b.refId, now);
  if (b.refType === 'watch' && b.refId) next = { ...next, watch: next.watch.map((w) => (w.id === b.refId ? { ...w, watched: false, watchedAt: null } : w)) };
  return replanToday(next, now, tz);
}

export function toggleBlock(state: State, blockId: string, now: number, tz: string): State {
  const b = state.blocks.find((x) => x.id === blockId);
  if (!b) return state;
  return b.status === 'done' ? markNotDone(state, blockId, now, tz) : markDone(state, blockId, now, tz);
}

/** Logs time you spent outside the plan (an extra session, a match, a study hour), with notes. */
export function logSession(state: State, entry: { refType: RefType; refId: string; date: string; minutes: number; note: string }, now: number, tz: string): State {
  let next: State = { ...state, logs: [...state.logs, { id: uid(), ...entry, minutes: Math.max(0, Math.round(entry.minutes)), note: entry.note.trim(), blockId: null, createdAt: new Date(now).toISOString() }] };
  if (entry.refType === 'task') next = settleTask(next, entry.refId, now);
  return replanToday(next, now, tz);
}

export function updateLog(state: State, logId: string, patch: { minutes?: number; note?: string }): State {
  return { ...state, logs: state.logs.map((l) => (l.id === logId ? { ...l, ...(patch.minutes !== undefined ? { minutes: Math.max(0, Math.round(patch.minutes)) } : {}), ...(patch.note !== undefined ? { note: patch.note.trim() } : {}) } : l)) };
}

/** Ticks a whole task off from a list. Any time not yet logged is logged now, so your month adds up. */
export function completeTask(state: State, taskId: string, now: number, tz: string, opts: { minutes?: number; note?: string } = {}): State {
  const task = state.tasks.find((t) => t.id === taskId);
  if (!task) return state;
  if (task.done) {
    const next: State = { ...state, logs: state.logs.filter((l) => l.blockId !== `complete:${taskId}`), tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, done: false, doneAt: null } : t)) };
    return replanToday(next, now, tz);
  }
  const remaining = Math.max(0, task.minutes - loggedMinutes(state, 'task', taskId));
  const minutes = opts.minutes ?? remaining;
  const created = new Date(now).toISOString();
  const logs = minutes > 0 || opts.note ? [...state.logs, { id: uid(), refType: 'task' as const, refId: taskId, date: dateOf(now, tz), minutes, note: (opts.note ?? '').trim(), blockId: `complete:${taskId}`, createdAt: created }] : state.logs;
  if (task.kind === 'makeup' && task.habitId) logs.push({ id: uid(), refType: 'habit', refId: task.habitId, date: dateOf(now, tz), minutes, note: '', blockId: `complete:${taskId}`, createdAt: created });
  return replanToday({ ...state, logs, tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, done: true, doneAt: created } : t)) }, now, tz);
}

/** "Not today": a task moves to tomorrow or later; a habit, goal or video is skipped for today. */
export function notToday(state: State, item: Pick<PlanItem, 'refType' | 'refId'>, now: number, tz: string): State {
  const today = dateOf(now, tz);
  if (!item.refId || !item.refType) return state;
  let next = state;
  if (item.refType === 'task') {
    next = { ...next, tasks: next.tasks.map((t) => (t.id === item.refId ? { ...t, notBefore: addDays(today, 1), day: t.day === today ? null : t.day, at: t.day === today ? null : t.at } : t)) };
  } else {
    next = { ...next, skips: [...new Set([...next.skips, `${item.refId}|${today}`])] };
  }
  next = { ...next, blocks: next.blocks.filter((b) => !(b.date === today && b.refId === item.refId && b.status === 'planned')) };
  return replanToday(next, now, tz);
}

/** Moves a task to a day of your choosing, and optionally a time. */
export function moveTask(state: State, taskId: string, day: string | null, at: string | null, now: number, tz: string): State {
  const next: State = { ...state, tasks: state.tasks.map((t) => (t.id === taskId ? { ...t, day, at: day ? at : null, notBefore: null } : t)) };
  return replanToday(next, now, tz);
}

/** Missed a habit session? A make-up session is planned at the next free time in the next couple of days. */
export function makeUp(state: State, blockId: string, now: number, tz: string): State {
  const b = state.blocks.find((x) => x.id === blockId);
  const habit = state.habits.find((h) => h.id === b?.refId);
  if (!b || !habit) return state;
  const today = dateOf(now, tz);
  const task: Task = {
    id: uid(), title: `${habit.name} (make-up)`, kind: 'makeup', subject: null, habitId: habit.id, minutes: habit.minutes, priority: 'high',
    due: addDays(today, 2), day: null, at: null, notBefore: null, done: false, doneAt: null, createdAt: new Date(now).toISOString(),
  };
  return replanToday({ ...state, tasks: [...state.tasks, task], blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, handled: true } : x)) }, now, tz);
}

/** Lets a missed slot go (its card disappears; tasks and goals still get their time elsewhere). */
export function dismissMissed(state: State, blockId: string): State {
  return { ...state, blocks: state.blocks.map((x) => (x.id === blockId ? { ...x, handled: true } : x)) };
}

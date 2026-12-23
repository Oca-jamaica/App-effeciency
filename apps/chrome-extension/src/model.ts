/**
 * Everything the planner keeps, in one small object saved in this browser (chrome.storage.local).
 * You put in tasks, habits, fixed commitments and preferences; the planner works out the timetable.
 */

export type Priority = 'high' | 'medium' | 'low';
export type When = 'any' | 'morning' | 'afternoon' | 'evening';

/** Something that needs doing once. Long tasks are split into sessions automatically. */
export interface Task {
  id: string;
  title: string;
  /** How long it takes in total, in minutes. */
  minutes: number;
  priority: Priority;
  /** Finish by this day (YYYY-MM-DD), if it has a deadline. */
  due: string | null;
  /** Don't plan it before this day ("not today" moves it here). */
  notBefore: string | null;
  done: boolean;
  doneAt: string | null;
  createdAt: string;
}

/** Something you keep doing: on set days (piano Mon–Fri) or a number of times a week (gym 3×). */
export interface Habit {
  id: string;
  name: string;
  minutes: number;
  /** Set days (0 = Sunday … 6 = Saturday). Empty when `timesPerWeek` is used. */
  days: number[];
  timesPerWeek: number | null;
  when: When;
  createdAt: string;
}

/** Time already taken: weekly (school, Mon–Fri 8:30–15:30) or one-off (dentist, Thu 16:00). */
export interface Commitment {
  id: string;
  title: string;
  from: string;
  to: string;
  /** Weekly days. Empty for a one-off commitment. */
  days: number[];
  /** The day of a one-off commitment. */
  date: string | null;
}

export interface Hours {
  start: string;
  end: string;
}

export interface Preferences {
  weekdayHours: Hours;
  weekendHours: Hours;
  /** When you focus best: tasks go there first. */
  focusWhen: When;
  /** Most task time to plan in one day, in hours. */
  maxTaskHours: number;
  /** Longest single sitting; longer tasks are split, with a break between sittings. */
  sessionMinutes: number;
  breakMinutes: number;
  /** Gap kept before and after commitments (travel, settling in). */
  bufferMinutes: number;
  /** Free time protected every day. */
  freeMinutes: number;
  /** Days with no tasks planned (habits still happen). */
  restDays: number[];
}

export type RefType = 'task' | 'habit';

/** A planned slot that has been saved (today's plan, and earlier days as a record). */
export interface SavedBlock {
  id: string;
  date: string;
  start: number;
  end: number;
  kind: 'task' | 'habit' | 'break';
  refType: RefType | null;
  refId: string | null;
  title: string;
  status: 'planned' | 'done' | 'missed';
  /** Why the planner put it here, in plain words. */
  reason?: string;
}

export interface State {
  version: 2;
  tasks: Task[];
  habits: Habit[];
  commitments: Commitment[];
  prefs: Preferences;
  blocks: SavedBlock[];
  /** Habit marks: "habitId|YYYY-MM-DD|done" or "…|skipped". */
  habitLog: string[];
  onboarded: boolean;
}

export const DEFAULT_PREFS: Preferences = {
  weekdayHours: { start: '08:00', end: '22:00' },
  weekendHours: { start: '09:00', end: '22:00' },
  focusWhen: 'any',
  maxTaskHours: 3,
  sessionMinutes: 60,
  breakMinutes: 10,
  bufferMinutes: 10,
  freeMinutes: 90,
  restDays: [],
};

export function emptyState(): State {
  return { version: 2, tasks: [], habits: [], commitments: [], prefs: structuredClone(DEFAULT_PREFS), blocks: [], habitLog: [], onboarded: false };
}

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? (v as Record<string, unknown>) : {});
const str = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);
const num = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const days = (v: unknown): number[] => [...new Set(arr<unknown>(v).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))];
const hhmm = (v: unknown, fallback: string): string => (typeof v === 'string' && HHMM.test(v) ? v : fallback);
const date = (v: unknown): string | null => (typeof v === 'string' && DATE.test(v) ? v : null);
const when = (v: unknown): When => (v === 'morning' || v === 'afternoon' || v === 'evening' ? v : 'any');
const hours = (v: unknown, fallback: Hours): Hours => {
  const o = obj(v);
  const h = { start: hhmm(o.start, fallback.start), end: hhmm(o.end, fallback.end) };
  return h.end > h.start ? h : { ...fallback };
};

function cleanPrefs(raw: unknown): Preferences {
  const o = obj(raw);
  return {
    weekdayHours: hours(o.weekdayHours, DEFAULT_PREFS.weekdayHours),
    weekendHours: hours(o.weekendHours, DEFAULT_PREFS.weekendHours),
    focusWhen: when(o.focusWhen),
    maxTaskHours: num(o.maxTaskHours, DEFAULT_PREFS.maxTaskHours, 0.5, 12),
    sessionMinutes: num(o.sessionMinutes, DEFAULT_PREFS.sessionMinutes, 25, 180),
    breakMinutes: num(o.breakMinutes, DEFAULT_PREFS.breakMinutes, 5, 30),
    bufferMinutes: num(o.bufferMinutes, DEFAULT_PREFS.bufferMinutes, 0, 60),
    freeMinutes: num(o.freeMinutes, DEFAULT_PREFS.freeMinutes, 0, 360),
    restDays: days(o.restDays),
  };
}

/**
 * Loads saved data safely: fills in anything missing, drops anything damaged, and upgrades data from the
 * first version of the extension (to-dos, busy times and weekly goals) so nothing is lost.
 */
export function normalizeState(raw: unknown): State {
  const r = obj(raw);
  if (r.version === 1) return normalizeState(migrateV1(r));
  const s: State = {
    version: 2,
    tasks: arr<Record<string, unknown>>(r.tasks)
      .filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string' && (t.title as string).trim())
      .map((t) => ({
        id: t.id as string,
        title: (t.title as string).slice(0, 200),
        minutes: Math.round(num(t.minutes, 30, 5, 1440)),
        priority: t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium',
        due: date(t.due),
        notBefore: date(t.notBefore),
        done: t.done === true,
        doneAt: typeof t.doneAt === 'string' ? t.doneAt : null,
        createdAt: str(t.createdAt, new Date(0).toISOString()),
      })),
    habits: arr<Record<string, unknown>>(r.habits)
      .filter((h) => h && typeof h.id === 'string' && typeof h.name === 'string')
      .map((h) => {
        const d = days(h.days);
        return {
          id: h.id as string,
          name: (h.name as string).slice(0, 80),
          minutes: Math.round(num(h.minutes, 30, 5, 600)),
          days: d,
          timesPerWeek: d.length ? null : Math.round(num(h.timesPerWeek, 3, 1, 7)),
          when: when(h.when),
          createdAt: str(h.createdAt, new Date(0).toISOString()),
        };
      }),
    commitments: arr<Record<string, unknown>>(r.commitments)
      .filter((c) => c && typeof c.id === 'string' && typeof c.title === 'string')
      .map((c) => ({ id: c.id as string, title: (c.title as string).slice(0, 80), from: hhmm(c.from, '09:00'), to: hhmm(c.to, '10:00'), days: days(c.days), date: date(c.date) }))
      .filter((c) => c.to > c.from && (c.days.length > 0 || c.date !== null)),
    prefs: cleanPrefs(r.prefs),
    blocks: arr<SavedBlock>(r.blocks).filter((b) => b && typeof b.id === 'string' && typeof b.start === 'number' && typeof b.end === 'number' && typeof b.date === 'string'),
    habitLog: arr<unknown>(r.habitLog).filter((x): x is string => typeof x === 'string' && /\|\d{4}-\d{2}-\d{2}\|(done|skipped)$/.test(x)),
    onboarded: r.onboarded === true,
  };
  return s;
}

/** The first version stored to-dos, busy times, weekly goals and simpler settings. */
function migrateV1(r: Record<string, unknown>): Record<string, unknown> {
  const settings = obj(r.settings);
  const pri = (p: unknown) => (p === 'high' ? 'high' : p === 'low' ? 'low' : 'medium');
  const goalHabits = arr<Record<string, unknown>>(r.goals).map((g) => {
    const perWeek = num(g.minutesPerWeek, 120, 15, 3000);
    const times = Math.max(1, Math.min(7, Math.round(perWeek / 60)));
    return { id: g.id, name: g.title, minutes: Math.max(15, Math.round(perWeek / times / 5) * 5), days: [], timesPerWeek: times, when: 'afternoon', createdAt: g.createdAt };
  });
  const dayHours = { start: hhmm(settings.dayStart, DEFAULT_PREFS.weekdayHours.start), end: hhmm(settings.dayEnd, DEFAULT_PREFS.weekdayHours.end) };
  return {
    version: 2,
    tasks: arr<Record<string, unknown>>(r.todos).map((t) => ({ ...t, priority: pri(t.priority), notBefore: null })),
    habits: [...arr(r.habits), ...goalHabits],
    commitments: arr<Record<string, unknown>>(r.busy).map((b) => ({ id: b.id, title: b.label, from: b.from, to: b.to, days: b.days, date: null })),
    prefs: { ...DEFAULT_PREFS, weekdayHours: dayHours, weekendHours: dayHours, maxTaskHours: num(settings.maxHoursPerDay, 3, 0.5, 12), freeMinutes: num(settings.freeMinutes, 90, 0, 360) },
    blocks: arr<Record<string, unknown>>(r.blocks)
      .filter((b) => b.refType !== 'goal')
      .map((b) => ({ ...b, refType: b.refType === 'todo' ? 'task' : b.refType })),
    habitLog: arr<unknown>(r.habitDone).filter((x): x is string => typeof x === 'string').map((x) => `${x}|done`),
    onboarded: settings.setupDone === true,
  };
}

export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, '');

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
export const WHEN_LABEL: Record<When, string> = { any: 'Any time', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** Common starting points, so setting up takes a few taps. */
export const COMMITMENT_PRESETS: Omit<Commitment, 'id'>[] = [
  { title: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30', date: null },
  { title: 'Work', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', date: null },
  { title: 'Morning routine', days: [0, 1, 2, 3, 4, 5, 6], from: '07:30', to: '08:15', date: null },
  { title: 'Dinner', days: [0, 1, 2, 3, 4, 5, 6], from: '18:30', to: '19:15', date: null },
];

export const HABIT_PRESETS: Omit<Habit, 'id' | 'createdAt'>[] = [
  { name: 'Piano practice', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'afternoon' },
  { name: 'Exercise', minutes: 45, days: [], timesPerWeek: 3, when: 'any' },
  { name: 'Reading', minutes: 20, days: [0, 1, 2, 3, 4, 5, 6], timesPerWeek: null, when: 'evening' },
  { name: 'Revision', minutes: 45, days: [1, 2, 3, 4], timesPerWeek: null, when: 'afternoon' },
];

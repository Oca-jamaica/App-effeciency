/** Everything the extension keeps, in one small object saved in the browser (chrome.storage.local). */

export type Priority = 'high' | 'normal' | 'low';
export type When = 'any' | 'morning' | 'afternoon' | 'evening';

export interface Todo {
  id: string;
  title: string;
  /** How long it takes, in minutes. */
  minutes: number;
  priority: Priority;
  /** Finish by this day (YYYY-MM-DD), if it has a deadline. */
  due: string | null;
  done: boolean;
  doneAt: string | null;
  createdAt: string;
}

/** Something you do every week: on fixed days (piano Mon–Fri) or a number of times (gym 3× a week). */
export interface Habit {
  id: string;
  name: string;
  minutes: number;
  /** Fixed days (0 = Sunday … 6 = Saturday). Empty when `timesPerWeek` is used. */
  days: number[];
  timesPerWeek: number | null;
  when: When;
  createdAt: string;
}

/** Time you want to put into something every week ("Spanish, 2 hours a week"), spread across the days. */
export interface Goal {
  id: string;
  title: string;
  minutesPerWeek: number;
  createdAt: string;
}

/** Time that's already taken, like school. Nothing is planned over it. */
export interface Busy {
  id: string;
  label: string;
  days: number[];
  from: string;
  to: string;
}

export type RefType = 'todo' | 'habit' | 'goal';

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
}

export interface Settings {
  dayStart: string;
  dayEnd: string;
  /** Most hours of to-dos and goals to plan in one day. */
  maxHoursPerDay: number;
  /** Free time to keep every day, in minutes. */
  freeMinutes: number;
  setupDone: boolean;
}

export interface State {
  version: 1;
  todos: Todo[];
  habits: Habit[];
  goals: Goal[];
  busy: Busy[];
  settings: Settings;
  blocks: SavedBlock[];
  /** Habit done-marks, as "habitId|YYYY-MM-DD". */
  habitDone: string[];
}

export const DEFAULT_SETTINGS: Settings = { dayStart: '08:00', dayEnd: '22:00', maxHoursPerDay: 3, freeMinutes: 90, setupDone: false };

export function emptyState(): State {
  return { version: 1, todos: [], habits: [], goals: [], busy: [], settings: { ...DEFAULT_SETTINGS }, blocks: [], habitDone: [] };
}

/** Fills in anything missing from older or damaged saved data, so the extension never breaks on load. */
export function normalizeState(raw: unknown): State {
  const base = emptyState();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<State>;
  const arr = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
  return {
    version: 1,
    todos: arr<Todo>(r.todos).filter((t) => t && typeof t.id === 'string' && typeof t.title === 'string'),
    habits: arr<Habit>(r.habits).filter((h) => h && typeof h.id === 'string'),
    goals: arr<Goal>(r.goals).filter((g) => g && typeof g.id === 'string'),
    busy: arr<Busy>(r.busy).filter((b) => b && typeof b.id === 'string'),
    settings: { ...DEFAULT_SETTINGS, ...(r.settings && typeof r.settings === 'object' ? r.settings : {}) },
    blocks: arr<SavedBlock>(r.blocks).filter((b) => b && typeof b.id === 'string' && typeof b.start === 'number'),
    habitDone: arr<string>(r.habitDone).filter((x) => typeof x === 'string'),
  };
}

export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, '');

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', normal: 'Normal', low: 'Low' };

/** Common starting points, so setting up takes a few taps. */
export const BUSY_PRESETS: Omit<Busy, 'id'>[] = [
  { label: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30' },
  { label: 'Morning routine', days: [0, 1, 2, 3, 4, 5, 6], from: '08:00', to: '08:30' },
  { label: 'Dinner', days: [0, 1, 2, 3, 4, 5, 6], from: '18:30', to: '19:15' },
  { label: 'Work', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00' },
];

export const HABIT_PRESETS: Omit<Habit, 'id' | 'createdAt'>[] = [
  { name: 'Piano practice', minutes: 30, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'afternoon' },
  { name: 'Reading', minutes: 20, days: [0, 1, 2, 3, 4, 5, 6], timesPerWeek: null, when: 'evening' },
  { name: 'Gym', minutes: 60, days: [], timesPerWeek: 3, when: 'any' },
  { name: 'Homework', minutes: 45, days: [1, 2, 3, 4, 5], timesPerWeek: null, when: 'afternoon' },
];

export const GOAL_PRESETS: Omit<Goal, 'id' | 'createdAt'>[] = [
  { title: 'Revision', minutesPerWeek: 180 },
  { title: 'Learn a language', minutesPerWeek: 120 },
  { title: 'Side project', minutesPerWeek: 120 },
];

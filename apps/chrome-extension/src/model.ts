/**
 * Everything the planner keeps, in one object saved in this browser (chrome.storage.local).
 * You put in tasks, homework, goals, habits, commitments and preferences; the planner works out when.
 */

export type Priority = 'high' | 'medium' | 'low';
export type When = 'any' | 'morning' | 'afternoon' | 'evening';
export type TaskKind = 'task' | 'homework' | 'makeup';

/** Something to get done once: a task, a piece of homework, or making up a missed habit session. */
export interface Task {
  id: string;
  title: string;
  kind: TaskKind;
  /** Homework subject ("Maths"). */
  subject: string | null;
  /** For a make-up session: the habit it makes up for. */
  habitId: string | null;
  /** How long it takes in total, in minutes. */
  minutes: number;
  priority: Priority;
  /** Finish by this day (YYYY-MM-DD). */
  due: string | null;
  /** Do it on this day (YYYY-MM-DD), if you want to choose. */
  day: string | null;
  /** …at this time (HH:MM), if you want to choose that too. */
  at: string | null;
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
  freq: 'days' | 'times';
  /** The set days, or for "times a week" the days it may happen on (empty = any day). 0 = Sunday. */
  days: number[];
  timesPerWeek: number;
  when: When;
  /** A set time (HH:MM), if it should happen at a particular time. */
  at: string | null;
  createdAt: string;
}

export interface Milestone {
  id: string;
  title: string;
  /** A test, a deadline, a checkpoint: shown on the calendar on its day. */
  date: string | null;
  done: boolean;
  doneAt: string | null;
}

/**
 * Something you're working towards. Either time every week ("Spanish, 2h a week"), or a total before a
 * date ("Maths test on 15 Jan: 6h of revision") — the time is slotted in wherever your week has room.
 */
export interface Goal {
  id: string;
  title: string;
  mode: 'weekly' | 'by-date';
  /** Minutes per week (weekly) or in total (by-date). */
  minutes: number;
  /** The test or target date (by-date); an optional end date for a weekly goal. */
  date: string | null;
  /** Days it may be worked on (empty = any day). */
  days: number[];
  when: When;
  milestones: Milestone[];
  done: boolean;
  createdAt: string;
}

/** Time already taken: weekly (school) or one-off (dentist on Thursday). */
export interface Commitment {
  id: string;
  title: string;
  from: string;
  to: string;
  /** Weekly days. Empty for a one-off. */
  days: number[];
  /** The day of a one-off. */
  date: string | null;
  /** Weekly commitments like school are off during holidays (unless you say otherwise). */
  holidayOff: boolean;
}

/** A holiday: weekly commitments that pause for holidays (school) don't happen, and weekend hours apply. */
export interface Holiday {
  id: string;
  name: string;
  from: string;
  to: string;
}

/** A video to watch, optionally given time in your week. */
export interface Watch {
  id: string;
  title: string;
  url: string | null;
  minutes: number;
  /** Give it a slot in your week (lowest priority, in free evening time). */
  plan: boolean;
  watched: boolean;
  watchedAt: string | null;
  createdAt: string;
}

export type RefType = 'task' | 'habit' | 'goal' | 'watch';

/** A record of something done: how long, and any notes (what you studied, the weights you lifted…). */
export interface Log {
  id: string;
  refType: RefType;
  refId: string;
  date: string;
  minutes: number;
  note: string;
  /** The planned slot this was done in, if any. */
  blockId: string | null;
  createdAt: string;
}

/** A monthly review: your reflections (the numbers are worked out from your logs). */
export interface Audit {
  month: string;
  wentWell: string;
  improve: string;
  focus: string;
  savedAt: string;
}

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
  /** Set by you (a task with a chosen time): never moved by re-planning. */
  fixed?: boolean;
  /** A missed slot you've dealt with (made up or let go), so it's no longer flagged. */
  handled?: boolean;
}

export interface Hours {
  start: string;
  end: string;
}

export interface Preferences {
  weekdayHours: Hours;
  weekendHours: Hours;
  focusWhen: When;
  maxTaskHours: number;
  sessionMinutes: number;
  breakMinutes: number;
  bufferMinutes: number;
  freeMinutes: number;
  restDays: number[];
}

export interface State {
  version: 3;
  tasks: Task[];
  habits: Habit[];
  goals: Goal[];
  commitments: Commitment[];
  holidays: Holiday[];
  watch: Watch[];
  logs: Log[];
  /** Habit days skipped on purpose: "habitId|YYYY-MM-DD". */
  skips: string[];
  audits: Audit[];
  prefs: Preferences;
  blocks: SavedBlock[];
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
  return {
    version: 3, tasks: [], habits: [], goals: [], commitments: [], holidays: [], watch: [], logs: [], skips: [], audits: [],
    prefs: structuredClone(DEFAULT_PREFS), blocks: [], onboarded: false,
  };
}

// ───────────────────────────── loading safely ─────────────────────────────

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
type Obj = Record<string, unknown>;
const arr = <T = Obj>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]).filter((x) => x !== null && x !== undefined) : []);
const obj = (v: unknown): Obj => (v && typeof v === 'object' ? (v as Obj) : {});
const str = (v: unknown, max = 200): string => (typeof v === 'string' ? v.slice(0, max) : '');
const id = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);
const num = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);
const days = (v: unknown): number[] => [...new Set(arr<unknown>(v).filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))].sort();
const hhmm = (v: unknown, fallback: string): string => (typeof v === 'string' && HHMM.test(v) ? v : fallback);
const time = (v: unknown): string | null => (typeof v === 'string' && HHMM.test(v) ? v : null);
const date = (v: unknown): string | null => (typeof v === 'string' && DATE.test(v) ? v : null);
const when = (v: unknown): When => (v === 'morning' || v === 'afternoon' || v === 'evening' ? v : 'any');
const iso = (v: unknown): string => (typeof v === 'string' && v ? v : new Date(0).toISOString());
const hours = (v: unknown, fallback: Hours): Hours => {
  const o = obj(v);
  const h = { start: hhmm(o.start, fallback.start), end: hhmm(o.end, fallback.end) };
  return h.end > h.start ? h : { ...fallback };
};
const REF_TYPES = new Set(['task', 'habit', 'goal', 'watch']);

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
 * Loads saved data safely: fills in anything missing, drops anything damaged, and upgrades data saved by
 * earlier versions of the extension so nothing is lost.
 */
export function normalizeState(raw: unknown): State {
  let r = obj(raw);
  if (r.version === 1) r = migrateV1(r);
  if (r.version === 2) r = migrateV2(r);
  const tasks: Task[] = arr(r.tasks)
    .filter((t) => id(t.id) && str(t.title).trim())
    .map((t) => ({
      id: t.id as string,
      title: str(t.title).trim(),
      kind: t.kind === 'homework' || t.kind === 'makeup' ? t.kind : 'task',
      subject: str(t.subject, 40).trim() || null,
      habitId: id(t.habitId),
      minutes: Math.round(num(t.minutes, 30, 5, 1440)),
      priority: t.priority === 'high' || t.priority === 'low' ? t.priority : 'medium',
      due: date(t.due),
      day: date(t.day),
      at: date(t.day) ? time(t.at) : null,
      notBefore: date(t.notBefore),
      done: t.done === true,
      doneAt: typeof t.doneAt === 'string' ? t.doneAt : null,
      createdAt: iso(t.createdAt),
    }));
  const habits: Habit[] = arr(r.habits)
    .filter((h) => id(h.id) && str(h.name).trim())
    .map((h) => {
      const freq = h.freq === 'times' ? 'times' : 'days';
      const d = days(h.days);
      return {
        id: h.id as string, name: str(h.name, 80).trim(), minutes: Math.round(num(h.minutes, 30, 5, 600)),
        freq: freq === 'days' && !d.length ? 'times' : freq, days: d, timesPerWeek: Math.round(num(h.timesPerWeek, 3, 1, 7)),
        when: when(h.when), at: time(h.at), createdAt: iso(h.createdAt),
      };
    });
  const goals: Goal[] = arr(r.goals)
    .filter((g) => id(g.id) && str(g.title).trim())
    .map((g) => ({
      id: g.id as string, title: str(g.title, 120).trim(), mode: g.mode === 'by-date' && date(g.date) ? 'by-date' : 'weekly',
      minutes: Math.round(num(g.minutes, 120, 15, 6000)), date: date(g.date), days: days(g.days), when: when(g.when),
      milestones: arr(g.milestones).filter((m) => id(m.id) && str(m.title).trim()).map((m) => ({ id: m.id as string, title: str(m.title, 120).trim(), date: date(m.date), done: m.done === true, doneAt: typeof m.doneAt === 'string' ? m.doneAt : null })),
      done: g.done === true, createdAt: iso(g.createdAt),
    }));
  const commitments: Commitment[] = arr(r.commitments)
    .filter((c) => id(c.id) && str(c.title).trim())
    .map((c) => ({ id: c.id as string, title: str(c.title, 80).trim(), from: hhmm(c.from, '09:00'), to: hhmm(c.to, '10:00'), days: days(c.days), date: date(c.date), holidayOff: c.holidayOff !== false }))
    .filter((c) => c.to > c.from && (c.days.length > 0 || c.date !== null));
  const holidays: Holiday[] = arr(r.holidays)
    .filter((x) => id(x.id) && date(x.from) && date(x.to) && (x.to as string) >= (x.from as string))
    .map((x) => ({ id: x.id as string, name: str(x.name, 60).trim() || 'Holiday', from: x.from as string, to: x.to as string }));
  const watch: Watch[] = arr(r.watch)
    .filter((w) => id(w.id) && str(w.title).trim())
    .map((w) => ({
      id: w.id as string, title: str(w.title).trim(), url: typeof w.url === 'string' && /^https?:\/\//i.test(w.url) ? w.url.slice(0, 2000) : null,
      minutes: Math.round(num(w.minutes, 15, 1, 600)), plan: w.plan === true, watched: w.watched === true, watchedAt: typeof w.watchedAt === 'string' ? w.watchedAt : null, createdAt: iso(w.createdAt),
    }));
  const logs: Log[] = arr(r.logs)
    .filter((l) => id(l.id) && REF_TYPES.has(l.refType as string) && id(l.refId) && date(l.date))
    .map((l) => ({ id: l.id as string, refType: l.refType as RefType, refId: l.refId as string, date: l.date as string, minutes: Math.round(num(l.minutes, 0, 0, 1440)), note: str(l.note, 4000), blockId: id(l.blockId), createdAt: iso(l.createdAt) }));
  return {
    version: 3,
    tasks,
    habits,
    goals,
    commitments,
    holidays,
    watch,
    logs,
    skips: arr<unknown>(r.skips).filter((x): x is string => typeof x === 'string' && /\|\d{4}-\d{2}-\d{2}$/.test(x)),
    audits: arr(r.audits).filter((a) => typeof a.month === 'string' && /^\d{4}-\d{2}$/.test(a.month)).map((a) => ({ month: a.month as string, wentWell: str(a.wentWell, 4000), improve: str(a.improve, 4000), focus: str(a.focus, 4000), savedAt: iso(a.savedAt) })),
    prefs: cleanPrefs(r.prefs),
    blocks: arr<SavedBlock>(r.blocks).filter((b) => typeof b.id === 'string' && typeof b.start === 'number' && typeof b.end === 'number' && typeof b.date === 'string'),
    onboarded: r.onboarded === true,
  };
}

/** The first version stored to-dos, busy times, weekly goals and simpler settings. */
function migrateV1(r: Obj): Obj {
  const settings = obj(r.settings);
  const dayHours = { start: hhmm(settings.dayStart, DEFAULT_PREFS.weekdayHours.start), end: hhmm(settings.dayEnd, DEFAULT_PREFS.weekdayHours.end) };
  return {
    version: 2,
    tasks: arr(r.todos).map((t) => ({ ...t, priority: t.priority === 'high' ? 'high' : t.priority === 'low' ? 'low' : 'medium' })),
    habits: arr(r.habits),
    v1Goals: arr(r.goals),
    commitments: arr(r.busy).map((b) => ({ id: b.id, title: b.label, from: b.from, to: b.to, days: b.days, date: null })),
    prefs: { ...DEFAULT_PREFS, weekdayHours: dayHours, weekendHours: dayHours, maxTaskHours: num(settings.maxHoursPerDay, 3, 0.5, 12), freeMinutes: num(settings.freeMinutes, 90, 0, 360) },
    blocks: arr(r.blocks).filter((b) => b.refType !== 'goal').map((b) => ({ ...b, refType: b.refType === 'todo' ? 'task' : b.refType })),
    habitLog: arr<unknown>(r.habitDone).filter((x): x is string => typeof x === 'string').map((x) => `${x}|done`),
    onboarded: settings.setupDone === true,
  };
}

/** The second version had no goals, logs or holidays, and kept habit ticks as marks. */
function migrateV2(r: Obj): Obj {
  const habits: Obj[] = arr(r.habits).map((h): Obj => ({ ...h, freq: days(h.days).length ? 'days' : 'times', timesPerWeek: h.timesPerWeek ?? 3, at: null }));
  const minutesOf = (habitId: string) => Math.round(num(habits.find((h) => h.id === habitId)?.minutes, 30, 5, 600));
  const blocks = arr<SavedBlock>(r.blocks);
  const logs: Log[] = [];
  for (const b of blocks) {
    if (b.status === 'done' && (b.refType === 'task' || b.refType === 'habit') && b.refId) {
      logs.push({ id: `log-${b.id}`, refType: b.refType, refId: b.refId, date: b.date, minutes: Math.round((b.end - b.start) / 60_000), note: '', blockId: b.id, createdAt: new Date(b.end).toISOString() });
    }
  }
  const skips: string[] = [];
  for (const k of arr<unknown>(r.habitLog).filter((x): x is string => typeof x === 'string')) {
    const [habitId, d, mark] = k.split('|');
    if (!habitId || !d || !DATE.test(d)) continue;
    if (mark === 'skipped') skips.push(`${habitId}|${d}`);
    else if (mark === 'done' && !logs.some((l) => l.refType === 'habit' && l.refId === habitId && l.date === d)) {
      logs.push({ id: `log-${habitId}-${d}`, refType: 'habit', refId: habitId, date: d, minutes: minutesOf(habitId), note: '', blockId: null, createdAt: `${d}T12:00:00.000Z` });
    }
  }
  // Weekly goals from the very first version became habits in the second; they're goals again now.
  const goals = arr(r.v1Goals).map((g) => ({ id: g.id, title: g.title, mode: 'weekly', minutes: g.minutesPerWeek, date: null, days: [], when: 'afternoon', milestones: [], done: false, createdAt: g.createdAt }));
  return {
    version: 3,
    tasks: arr(r.tasks).map((t) => ({ ...t, kind: 'task', subject: null, habitId: null, day: null, at: null })),
    habits: habits.filter((h) => !goals.some((g) => g.id === h.id)),
    goals,
    commitments: arr(r.commitments).map((c) => ({ ...c, holidayOff: true })),
    holidays: [],
    watch: [],
    logs,
    skips,
    audits: [],
    prefs: r.prefs,
    blocks,
    onboarded: r.onboarded,
  };
}

export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto ? globalThis.crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^a-zA-Z0-9-]/g, '');

export const PRIORITY_LABEL: Record<Priority, string> = { high: 'High', medium: 'Medium', low: 'Low' };
export const WHEN_LABEL: Record<When, string> = { any: 'Any time', morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };

/** Common starting points, so setting up takes a few taps. */
export const COMMITMENT_PRESETS: Omit<Commitment, 'id'>[] = [
  { title: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30', date: null, holidayOff: true },
  { title: 'Work', days: [1, 2, 3, 4, 5], from: '09:00', to: '17:00', date: null, holidayOff: true },
  { title: 'Morning routine', days: [0, 1, 2, 3, 4, 5, 6], from: '07:30', to: '08:15', date: null, holidayOff: false },
  { title: 'Dinner', days: [0, 1, 2, 3, 4, 5, 6], from: '18:30', to: '19:15', date: null, holidayOff: false },
];

export const HABIT_PRESETS: Omit<Habit, 'id' | 'createdAt'>[] = [
  { name: 'Piano practice', minutes: 30, freq: 'days', days: [1, 2, 3, 4, 5], timesPerWeek: 5, when: 'afternoon', at: null },
  { name: 'Gym', minutes: 60, freq: 'times', days: [], timesPerWeek: 3, when: 'any', at: null },
  { name: 'Football', minutes: 90, freq: 'times', days: [], timesPerWeek: 2, when: 'afternoon', at: null },
  { name: 'Reading', minutes: 20, freq: 'days', days: [0, 1, 2, 3, 4, 5, 6], timesPerWeek: 7, when: 'evening', at: null },
];

export const SUBJECTS = ['Maths', 'English', 'Science', 'History', 'Geography', 'Languages', 'Art', 'Music', 'Computing', 'Economics'];

/** The data, kept current: loads it, re-plans today, saves, and re-renders on any change (here or in another view). */
import { addDays } from '../../../../packages/domain/src/index.ts';
import { toast, type ToastAction } from '../dom.ts';
import type { State } from '../model.ts';
import { dateOf, localTimeZone, planWeek, replanToday, weekOf, type WeekPlan } from '../plan.ts';
import { formatMinutes } from '../quickadd.ts';
import { loadState, onExternalChange, saveState } from '../store.ts';

export interface App {
  state: State;
  tz: string;
  now: () => number;
  today: () => string;
  /** Changes the data, re-plans, saves and redraws. Pass a previous state to offer Undo, or another action. */
  update: (fn: (s: State) => State, message?: string, extra?: State | ToastAction) => void;
  /** The plan for the week starting `start` (cached until something changes). */
  week: (start: string) => WeekPlan;
}

export async function startApp(render: (app: App) => void): Promise<App> {
  const tz = localTimeZone();
  let lastSaved = '';
  let version = 0;
  let cache = new Map<string, WeekPlan>();
  let cacheKey = '';
  const app: App = {
    state: await loadState(),
    tz,
    now: () => Date.now(),
    today: () => dateOf(Date.now(), tz),
    update(fn, message, extra) {
      app.state = replanToday(fn(app.state), Date.now(), tz);
      persist();
      render(app);
      if (!message) return;
      if (extra && 'label' in extra) toast(message, extra);
      else toast(message, extra ? () => app.update(() => extra as State) : undefined);
    },
    week(start) {
      const key = `${version}:${Math.floor(Date.now() / 60_000)}`;
      if (key !== cacheKey) {
        cache = new Map();
        cacheKey = key;
      }
      let w = cache.get(start);
      if (!w) {
        w = planWeek(app.state, start, Date.now(), tz);
        cache.set(start, w);
      }
      return w;
    },
  };
  const persist = () => {
    version++;
    lastSaved = JSON.stringify(app.state);
    void saveState(app.state);
  };
  const refresh = (): boolean => {
    const next = replanToday(app.state, Date.now(), tz);
    if (JSON.stringify(next) === JSON.stringify(app.state)) return false;
    app.state = next;
    persist();
    return true;
  };
  refresh();
  lastSaved ||= JSON.stringify(app.state);
  render(app);
  onExternalChange(async () => {
    const s = await loadState();
    const json = JSON.stringify(s);
    if (json === lastSaved) return;
    app.state = s;
    lastSaved = json;
    version++;
    render(app);
  });
  // As time passes, finished slots become "missed" and their work moves later; the now line moves too.
  setInterval(() => {
    refresh();
    render(app);
  }, 60_000);
  return app;
}

// ───────────────────────────── formatting ─────────────────────────────

export const dur = formatMinutes;

export function fmtTime(ms: number, tz: string): string {
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit', timeZone: tz }).format(ms);
}

export function fmtDay(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }): string {
  return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, opts);
}

/** "Today", "Tomorrow", or "Wed". */
export function relDay(date: string, today: string, style: 'short' | 'long' = 'short'): string {
  if (date === today) return 'Today';
  if (date === addDays(today, 1)) return 'Tomorrow';
  return fmtDay(date, { weekday: style });
}

/** "today", "tomorrow", or "Wed" — for the middle of a sentence. */
export const relDayLower = (date: string, today: string): string => {
  const r = relDay(date, today);
  return r === 'Today' || r === 'Tomorrow' ? r.toLowerCase() : r;
};

export const DAY_OPTIONS = [1, 2, 3, 4, 5, 6, 0].map((d) => ({ value: d, label: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d]! }));

export function daysLabel(days: readonly number[]): string {
  const s = new Set(days);
  if (s.size === 7) return 'Every day';
  if (s.size === 5 && [1, 2, 3, 4, 5].every((d) => s.has(d))) return 'Weekdays';
  if (s.size === 2 && s.has(0) && s.has(6)) return 'Weekends';
  return DAY_OPTIONS.filter((d) => s.has(d.value)).map((d) => d.label).join(', ');
}

export function weekLabel(start: string): string {
  const end = addDays(start, 6);
  const sameMonth = start.slice(5, 7) === end.slice(5, 7);
  return `${fmtDay(start, { day: 'numeric', ...(sameMonth ? {} : { month: 'short' }) })} – ${fmtDay(end, { day: 'numeric', month: 'short' })}`;
}

export const thisWeekStart = (app: App) => weekOf(app.today()).start;

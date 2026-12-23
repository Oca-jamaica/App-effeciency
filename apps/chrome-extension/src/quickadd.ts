/**
 * Reads what you type into the add box:
 *   "Essay 2h !high by fri"        a task: 2 hours, high priority, due Friday
 *   "Revise vectors 45m on wed"    a task to do on Wednesday
 *   "Worksheet 30m #maths"         homework for Maths (due tomorrow unless you say)
 *   "Dentist thu 4pm"              a fixed appointment (anything with a time, unless you picked Task)
 *   "https://youtu.be/… 20m"       a video to watch
 */
import { addDays, formatTime, parseCapture } from '../../../packages/domain/src/index.ts';
import { SUBJECTS, type Priority } from './model.ts';

export type EntryType = 'task' | 'homework' | 'event' | 'watch';

export type Parsed =
  | { kind: 'task' | 'homework'; title: string; minutes: number; priority: Priority; due: string | null; day: string | null; at: string | null; subject: string | null; understood: string[] }
  | { kind: 'commitment'; title: string; date: string; from: string; to: string; understood: string[] }
  | { kind: 'watch'; title: string; url: string | null; minutes: number; understood: string[] };

export interface EntryDefaults {
  minutes: number;
  priority: Priority;
  /** Set when you've picked a type yourself; otherwise it's worked out from what you type. */
  type?: EntryType;
  due?: string | null;
  day?: string | null;
}

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
const ON_DAY = /\bon\s+(today|tonight|tomorrow|tmrw|tmr|mon(day)?|tue(s(day)?)?|wed(nesday)?|thu(r(s(day)?)?)?|fri(day)?|sat(urday)?|sun(day)?)\b/i;
const URL = /\bhttps?:\/\/\S+/i;

export function subjectFrom(tags: readonly string[]): string | null {
  for (const t of tags) {
    const known = SUBJECTS.find((s) => s.toLowerCase() === t.toLowerCase() || s.toLowerCase().startsWith(t.toLowerCase()) && t.length >= 4);
    if (known) return known;
  }
  return tags[0] ? tags[0].charAt(0).toUpperCase() + tags[0].slice(1) : null;
}

export function parseEntry(text: string, today: string, defaults: EntryDefaults): Parsed | null {
  const url = URL.exec(text)?.[0] ?? null;
  const rest = url ? text.replace(url, ' ') : text;
  const d = parseCapture(rest, today);
  const title = d.title.replace(/\s+(by|due|on|before|for|at)$/i, '').trim().slice(0, 200);
  const type = defaults.type ?? (url ? 'watch' : d.timeMinutes !== null ? 'event' : d.tags.some((t) => SUBJECTS.some((s) => s.toLowerCase() === t.toLowerCase())) ? 'homework' : 'task');

  if (type === 'watch') {
    const name = title || (url ? url.replace(/^https?:\/\/(www\.)?/, '').slice(0, 60) : '');
    if (!name) return null;
    const minutes = Math.max(1, Math.min(600, d.durationMinutes ?? defaults.minutes));
    return { kind: 'watch', title: name, url, minutes, understood: ['video to watch', `${formatMinutes(minutes)}`] };
  }
  if (!title) return null;
  if (type === 'event' && d.timeMinutes !== null) {
    const length = d.durationMinutes ?? 60;
    const end = Math.min(d.timeMinutes + length, 23 * 60 + 59);
    const date = d.date ?? today;
    return {
      kind: 'commitment', title, date, from: formatTime(d.timeMinutes), to: formatTime(end),
      understood: [`fixed: ${date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : dayLabel(date)}`, `${formatTime(d.timeMinutes)}–${formatTime(end)}`],
    };
  }
  const homework = type === 'homework';
  const priority: Priority = d.priority === null ? defaults.priority : d.priority <= 2 ? 'high' : d.priority >= 4 ? 'low' : 'medium';
  const minutes = Math.max(5, Math.min(1440, d.durationMinutes ?? defaults.minutes));
  let due: string | null = null;
  let day: string | null = null;
  let at: string | null = null;
  if (d.timeMinutes !== null) {
    // A task with a time of its own: it happens then.
    day = d.date ?? defaults.day ?? today;
    at = formatTime(d.timeMinutes);
  } else if (d.date && ON_DAY.test(rest)) day = d.date;
  else due = d.date;
  due ??= defaults.due ?? (homework && !day ? addDays(today, 1) : null);
  day ??= defaults.day ?? null;
  const subject = homework ? subjectFrom(d.tags) : null;
  const understood: string[] = [];
  if (homework) understood.push(subject ? `${subject} homework` : 'homework');
  if (d.durationMinutes !== null) understood.push(formatMinutes(minutes));
  if (d.priority !== null) understood.push(`${priority} priority`);
  if (day) understood.push(`on ${dayLabel(day)}${at ? ` at ${at}` : ''}`);
  if (due) understood.push(`due ${dayLabel(due)}`);
  return { kind: homework ? 'homework' : 'task', title, minutes, priority, due, day, at, subject, understood };
}

export function formatMinutes(m: number): string {
  const total = Math.max(0, Math.round(m));
  const h = Math.floor(total / 60);
  const r = total % 60;
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`;
}

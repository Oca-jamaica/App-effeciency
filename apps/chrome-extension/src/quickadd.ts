/**
 * Reads what you type into the add box. "Essay 2h !high fri" is a task (2 hours, high priority, due
 * Friday). Anything with a time of day, like "Dentist thu 4pm", is a fixed commitment at that time.
 */
import { addDays, formatTime, parseCapture } from '../../../packages/domain/src/index.ts';
import type { Priority } from './model.ts';

export type Parsed =
  | { kind: 'task'; title: string; minutes: number; priority: Priority; due: string | null; understood: string[] }
  | { kind: 'commitment'; title: string; date: string; from: string; to: string; understood: string[] };

const dayLabel = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });

export function parseEntry(text: string, today: string, defaults: { minutes: number; priority: Priority }): Parsed | null {
  const d = parseCapture(text, today);
  const title = d.title.replace(/\s+(by|due|on|before|for|at)$/i, '').trim().slice(0, 200);
  if (!title) return null;
  if (d.timeMinutes !== null) {
    const length = d.durationMinutes ?? 60;
    const end = Math.min(d.timeMinutes + length, 23 * 60 + 59);
    const date = d.date ?? today;
    return {
      kind: 'commitment', title, date, from: formatTime(d.timeMinutes), to: formatTime(end),
      understood: [`fixed: ${date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : dayLabel(date)}`, `${formatTime(d.timeMinutes)}–${formatTime(end)}`],
    };
  }
  const priority: Priority = d.priority === null ? defaults.priority : d.priority <= 2 ? 'high' : d.priority >= 4 ? 'low' : 'medium';
  const minutes = Math.max(5, Math.min(1440, d.durationMinutes ?? defaults.minutes));
  const understood: string[] = [];
  if (d.durationMinutes !== null) understood.push(formatMinutes(minutes));
  if (d.priority !== null) understood.push(`${priority} priority`);
  if (d.date) understood.push(`due ${dayLabel(d.date)}`);
  return { kind: 'task', title, minutes, priority, due: d.date, understood };
}

export function formatMinutes(m: number): string {
  const total = Math.max(0, Math.round(m));
  const h = Math.floor(total / 60);
  const r = total % 60;
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`;
}

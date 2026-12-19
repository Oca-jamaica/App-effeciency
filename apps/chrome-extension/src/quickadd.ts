/** Reads a quick to-do like "Essay 1h !high fri" into a title, a length, a priority and a due day. */
import { parseCapture } from '../../../packages/domain/src/index.ts';
import type { Priority } from './model.ts';

export interface ParsedTodo {
  title: string;
  minutes: number;
  priority: Priority;
  due: string | null;
  /** What was picked up from the text, for a "got it" hint. */
  understood: string[];
}

export function parseTodo(text: string, today: string, defaults: { minutes: number; priority: Priority }): ParsedTodo | null {
  const d = parseCapture(text, today);
  const title = d.title.replace(/\s+(by|due|on|before|for)$/i, '').trim().slice(0, 200);
  if (!title) return null;
  const priority: Priority = d.priority === null ? defaults.priority : d.priority <= 2 ? 'high' : d.priority >= 4 ? 'low' : 'normal';
  const minutes = Math.max(5, Math.min(600, d.durationMinutes ?? defaults.minutes));
  const understood: string[] = [];
  if (d.durationMinutes !== null) understood.push(formatMinutes(minutes));
  if (d.priority !== null) understood.push(`${priority} priority`);
  if (d.date) understood.push(`by ${new Date(`${d.date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`);
  return { title, minutes, priority, due: d.date, understood };
}

export function formatMinutes(m: number): string {
  const h = Math.floor(m / 60);
  const r = m % 60;
  return h === 0 ? `${r}m` : r === 0 ? `${h}h` : `${h}h ${r}m`;
}

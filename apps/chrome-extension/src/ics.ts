/** Getting the plan into Google Calendar: a one-off "add this" link, or the whole week as an .ics file. */
import type { PlanItem } from './plan.ts';

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** Google Calendar's own "new event" page, filled in. Nothing is sent anywhere until you press Save there. */
export function googleCalendarLink(item: Pick<PlanItem, 'title' | 'start' | 'end'>): string {
  const p = new URLSearchParams({ action: 'TEMPLATE', text: item.title, dates: `${stamp(item.start)}/${stamp(item.end)}`, details: 'Planned with ASCEND' });
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
}

/** Folds lines longer than 75 octets, as the iCalendar format requires. */
function fold(line: string): string {
  const out: string[] = [];
  let rest = line;
  while (new TextEncoder().encode(rest).length > 75) {
    let cut = 74;
    while (new TextEncoder().encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

/** An .ics calendar of planned items (busy times are left out: they're already in your calendar). */
export function toIcs(items: readonly PlanItem[], now: number): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASCEND//Week planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const i of items) {
    if (i.kind === 'busy') continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${i.key.replace(/[^a-zA-Z0-9_.:-]/g, '_')}@ascend`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(i.start)}`,
      `DTEND:${stamp(i.end)}`,
      fold(`SUMMARY:${escapeText(i.title)}`),
      `DESCRIPTION:${escapeText(i.kind === 'habit' ? 'Weekly habit' : i.kind === 'goal' ? 'Weekly goal' : 'To-do')} · planned with ASCEND`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** Saves the timetable as an .ics calendar file, for any calendar app. Nothing is sent anywhere. */
import type { PlanItem } from './plan.ts';

const stamp = (ms: number) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

function escapeText(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
}

/** Folds lines longer than 75 octets, as the iCalendar format requires. */
function fold(line: string): string {
  const enc = new TextEncoder();
  const out: string[] = [];
  let rest = line;
  while (enc.encode(rest).length > 75) {
    let cut = 74;
    while (enc.encode(rest.slice(0, cut)).length > 74) cut--;
    out.push(rest.slice(0, cut));
    rest = ` ${rest.slice(cut)}`;
  }
  out.push(rest);
  return out.join('\r\n');
}

/** Planned tasks and habits (commitments are left out: they're already in your calendar). */
export function toIcs(items: readonly PlanItem[], now: number): string {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ASCEND//Weekly planner//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH'];
  for (const i of items) {
    if (i.kind === 'commitment') continue;
    lines.push(
      'BEGIN:VEVENT',
      `UID:${i.key.replace(/[^a-zA-Z0-9_.:-]/g, '_')}@ascend`,
      `DTSTAMP:${stamp(now)}`,
      `DTSTART:${stamp(i.start)}`,
      `DTEND:${stamp(i.end)}`,
      fold(`SUMMARY:${escapeText(i.title)}`),
      `DESCRIPTION:${i.kind.charAt(0).toUpperCase() + i.kind.slice(1)} · planned by ASCEND`,
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

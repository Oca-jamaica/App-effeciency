/** Today and Planned: what's happening now, and the week ahead. */
import { addDays, enumerateDates } from '../../../../packages/domain/src/index.ts';
import { h, svg } from '../dom.ts';
import { holidayOn, markersOn, minutesOf, notToday, type DayPlan, type WeekPlan } from '../plan.ts';
import { auditDue, monthName } from '../progress.ts';
import { dur, fmtDay, fmtTime, relDay, type App } from './core.ts';
import { dayStrip, dayTimeline, doneWithNoteOffer, markerChips, missedCard, section } from './kit.ts';

/** When the week can't fit everything: what's short, and one-tap fixes. */
export function overflowNotice(app: App, week: WeekPlan): HTMLElement | null {
  if (!week.overflow.length) return null;
  const p = app.state.prefs;
  const total = week.overflow.reduce((m, o) => m + o.missingMinutes, 0);
  return h('div', { class: 'notice' },
    h('strong', null, `${dur(total)} won’t fit`),
    h('ul', null, week.overflow.slice(0, 4).map((o) => h('li', null, `${o.title} — ${dur(o.missingMinutes)} short${o.due ? ` by ${fmtDay(o.due, { weekday: 'short' })}` : ' this week'}`))),
    h('div', { class: 'actions' },
      p.maxTaskHours < 8 ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, maxTaskHours: s.prefs.maxTaskHours + 1 } }), `Up to ${p.maxTaskHours + 1}h a day now`) }, `Allow ${p.maxTaskHours + 1}h a day`) : null,
      p.freeMinutes > 30 ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, freeMinutes: Math.max(30, s.prefs.freeMinutes - 30) } }), 'Keeping a little less free time each day') }, 'Less free time') : null,
      p.restDays.length ? h('button', { type: 'button', class: 'btn small', onClick: () => app.update((s) => ({ ...s, prefs: { ...s.prefs, restDays: [] } }), 'Rest days can be used now') }, 'Use rest days') : null));
}

/** "Now" or "Next" at the top of today. */
function nowCard(app: App, day: DayPlan): HTMLElement | null {
  const now = app.now();
  const next = day.items.find((i) => i.kind !== 'commitment' && i.end > now && i.status !== 'done' && i.status !== 'missed');
  if (!next) return null;
  const live = next.start <= now;
  const progress = live ? Math.min(1, (now - next.start) / (next.end - next.start)) : 0;
  return h('div', { class: `now-card k-${next.kind}` },
    h('div', { class: 'now-top' }, h('span', { class: 'eyebrow' }, live ? 'Now' : `Next · ${fmtTime(next.start, app.tz)}`), h('span', { class: 'muted small' }, live ? `${dur((next.end - now) / 60_000)} left` : `in ${dur((next.start - now) / 60_000)}`)),
    h('div', { class: 'now-title' }, next.title),
    next.reason ? h('div', { class: 'muted small' }, next.reason) : null,
    live ? h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(progress * 100)}%` } })) : null,
    next.blockId ? h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'btn primary', onClick: () => doneWithNoteOffer(app, next) }, 'Done'),
      h('button', { type: 'button', class: 'btn ghost', onClick: () => { const before = app.state; app.update((s) => notToday(s, next, app.now(), app.tz), next.refType === 'task' ? `${next.title} moved to tomorrow or later` : `${next.title} skipped today`, before); } }, 'Not today')) : null);
}

function daySummary(day: DayPlan): string {
  const work = day.items.filter((i) => i.kind !== 'commitment').reduce((m, i) => m + minutesOf(i), 0);
  const fixed = day.items.filter((i) => i.kind === 'commitment').reduce((m, i) => m + minutesOf(i), 0);
  const free = Math.max(0, day.dayMinutes - work - fixed);
  return work ? `${dur(work)} planned · ${dur(free)} free` : `${dur(free)} free`;
}

export function todayView(app: App, week: WeekPlan, openAudit: (month: string) => void): HTMLElement {
  const today = app.today();
  const day = week.days.find((d) => d.date === today);
  const due = auditDue(app.state, today);
  const holiday = holidayOn(app.state, today);
  return h('div', { class: 'stack' },
    due ? h('button', { type: 'button', class: 'audit-banner', onClick: () => openAudit(due) },
      svg('M3 13V8M8 13V3M13 13v-7', 16),
      h('span', null, h('strong', null, `Your ${monthName(due, { month: 'long' })} audit is ready`), h('span', { class: 'muted small' }, 'See how the month went and set a focus for the next.'))) : null,
    holiday ? h('div', { class: 'holiday-banner' }, h('strong', null, holiday.name), h('span', { class: 'muted small' }, ` until ${fmtDay(holiday.to, { weekday: 'short', day: 'numeric', month: 'short' })} · school-type commitments are off`)) : null,
    overflowNotice(app, week),
    day ? markerChips(day.markers.filter((m) => m.kind !== 'holiday')) : null,
    day ? nowCard(app, day) : null,
    missedCard(app),
    day ? h('div', { class: 'day-head' }, h('h2', null, 'Today', h('span', { class: 'day-date' }, fmtDay(today, { weekday: 'long', day: 'numeric', month: 'long' }))), h('span', { class: 'muted small' }, daySummary(day))) : null,
    day ? dayTimeline(app, day) : null);
}

export function plannedView(app: App, week: WeekPlan, selected: string, onPick: (d: string) => void): HTMLElement {
  const today = app.today();
  const day = week.days.find((d) => d.date === selected) ?? week.days[0]!;
  // Tests, milestones and deadlines in the next two weeks.
  const upcoming = enumerateDates(today, addDays(today, 14)).flatMap((d) => markersOn(app.state, d).filter((m) => m.kind !== 'holiday').map((m) => ({ d, m })));
  return h('div', { class: 'stack' },
    overflowNotice(app, week),
    dayStrip(app, week.days, day.date, onPick),
    h('div', { class: 'day-head' },
      h('h2', null, day.date === today ? 'Today' : fmtDay(day.date, { weekday: 'long' }), h('span', { class: 'day-date' }, fmtDay(day.date, { day: 'numeric', month: 'long' }))),
      h('span', { class: 'muted small' }, daySummary(day))),
    markerChips(day.markers),
    dayTimeline(app, day),
    upcoming.length ? section('Coming up', 'tests, milestones and deadlines', h('ul', { class: 'upcoming' }, upcoming.slice(0, 10).map(({ d, m }) => h('li', null,
      h('span', { class: 'up-day' }, relDay(d, today), h('small', null, fmtDay(d, { day: 'numeric', month: 'short' }))),
      h('span', { class: `marker m-${m.kind}` }, h('strong', null, m.kind === 'test' ? 'Test' : m.kind === 'milestone' ? 'Milestone' : 'Due'), ` ${m.title}`))))) : null);
}

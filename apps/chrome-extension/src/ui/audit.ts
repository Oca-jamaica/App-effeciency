/** The monthly audit: how the month went, from your logs, and your reflections on it. */
import { h, toast, type Child } from '../dom.ts';
import { addMonth, auditStats, monthName, monthOf } from '../progress.ts';
import { dur, fmtDay, type App } from './core.ts';
import { section } from './kit.ts';

export function auditView(app: App, month: string, go: (month: string) => void): HTMLElement {
  const today = app.today();
  const a = auditStats(app.state, month, today);
  const saved = app.state.audits.find((x) => x.month === month);
  const stat = (value: string, label: string) => h('div', { class: 'stat' }, h('strong', null, value), h('span', null, label));
  const kinds: [string, number][] = [['Homework', a.byKind.homework], ['Tasks', a.byKind.tasks], ['Habits', a.byKind.habits], ['Goals', a.byKind.goals], ['Videos', a.byKind.videos]];
  const maxKind = Math.max(1, ...kinds.map(([, m]) => m));
  const field = (id: string, label: string, value: string, placeholder: string) => {
    const t = h('textarea', { class: 'input', id, rows: '3', maxlength: '4000', placeholder, 'aria-label': label });
    t.value = value;
    return { el: h('label', { class: 'field' }, h('span', { class: 'label strong' }, label), t), value: () => t.value };
  };
  const wentWell = field('audit-well', 'What went well?', saved?.wentWell ?? '', 'Habits you kept, things you finished, wins…');
  const improve = field('audit-improve', 'What would you change?', saved?.improve ?? '', 'What slipped, what got in the way…');
  const focus = field('audit-focus', 'Focus for next month', saved?.focus ?? '', 'One or two things to aim for…');
  const empty = a.minutes === 0 && !a.tasksDone && !a.homeworkDone;
  const body: Child[] = [
    h('div', { class: 'month-nav' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Previous month', onClick: () => go(addMonth(month, -1)) }, '‹'),
      h('h2', null, monthName(month)),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Next month', disabled: month >= monthOf(today), onClick: () => go(addMonth(month, 1)) }, '›')),
    a.partial ? h('p', { class: 'muted small' }, `So far — up to ${fmtDay(a.to, { day: 'numeric', month: 'long' })}.`) : null,
  ];
  if (empty) {
    body.push(h('div', { class: 'empty' }, h('p', null, 'Nothing logged this month.'), h('p', { class: 'muted small' }, 'As you tick things off, your month adds up here.')));
  } else {
    body.push(
      h('div', { class: 'stat-row' }, stat(dur(a.minutes), 'logged'), stat(String(a.activeDays), 'active days'), stat(String(a.tasksDone + a.homeworkDone), 'tasks & homework done'), stat(String(a.missed), 'missed')),
      section('Where the time went', a.bestDay ? `most on ${a.bestDay}s` : null,
        h('div', { class: 'kinds' }, kinds.filter(([, m]) => m > 0).map(([label, m]) => h('div', { class: 'kind' }, h('span', null, label), h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round((m / maxKind) * 100)}%` } })), h('span', { class: 'num' }, dur(m)))))),
      a.homeworkDone ? h('p', { class: 'small' }, `Homework: ${a.homeworkDone} done${a.homeworkLate ? `, ${a.homeworkLate} after the due date` : ', all on time'}.`) : null,
      a.habits.length ? section('Habits', 'sessions done of those planned', h('ul', { class: 'list' }, a.habits.map((x) => h('li', null,
        h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, x.name), h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(Math.min(1, x.expected ? x.done / x.expected : 1) * 100)}%` } }))),
        h('span', { class: 'num' }, `${x.done}/${x.expected}`))))) : null,
      a.goals.length ? section('Goals', null, h('ul', { class: 'list' }, a.goals.map((g) => h('li', null,
        h('div', { class: 'list-main' }, h('span', { class: 'list-title' }, g.title), g.target ? h('div', { class: 'bar' }, h('div', { style: { width: `${Math.round(Math.min(1, g.minutes / Math.max(1, g.target)) * 100)}%` } })) : null),
        h('span', { class: 'num' }, g.target ? `${dur(g.minutes)} / ${dur(g.target)}` : dur(g.minutes)))))) : null,
      a.milestones.length ? section('Milestones reached', null, h('ul', { class: 'plain' }, a.milestones.map((m) => h('li', null, m)))) : null,
      a.videos ? h('p', { class: 'small' }, `${a.videos} video${a.videos === 1 ? '' : 's'} watched.`) : null,
      a.notes.length ? section('From your notes', null, h('ul', { class: 'notes' }, a.notes.map((n) => h('li', null, h('span', { class: 'muted small' }, `${fmtDay(n.date)} · ${n.title}`), h('span', null, n.note))))) : null,
    );
  }
  body.push(section('Reflect', saved ? `saved ${fmtDay(saved.savedAt.slice(0, 10))}` : null,
    wentWell.el, improve.el, focus.el,
    h('button', { type: 'button', class: 'btn primary', onClick: () => {
      const entry = { month, wentWell: wentWell.value().trim(), improve: improve.value().trim(), focus: focus.value().trim(), savedAt: new Date().toISOString() };
      app.update((s) => ({ ...s, audits: [...s.audits.filter((x) => x.month !== month), entry] }));
      toast(`${monthName(month, { month: 'long' })} audit saved`);
    } }, saved ? 'Update' : 'Save audit')));
  const others = app.state.audits.filter((x) => x.month !== month).sort((x, y) => y.month.localeCompare(x.month));
  if (others.length) body.push(section('Past audits', null, h('div', { class: 'chips' }, others.map((x) => h('button', { type: 'button', class: 'chip', onClick: () => go(x.month) }, monthName(x.month, { month: 'short', year: 'numeric' }))))));
  return h('div', { class: 'stack-lg audit' }, body);
}

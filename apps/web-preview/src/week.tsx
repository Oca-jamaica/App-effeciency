/* Plan my week: the simple way in. Add habits and this week's goals; they go straight into the planner. */
import { addDays, describeFrequency, enumerateDates, formatHours, type PlanResult } from '../../../packages/domain/src/index.ts';
import { nextRank, nowIso, store, todayStr, uid, weekStart, type BlockedArea, type Habit, type Task } from './store.ts';
import { blockedOn, blocksOn, clock, dateLabel, eventsOn, habitRule, planAhead, recordedMinutesByTask } from './logic.ts';
import { Bar, Btn, Check, Chips, DAYS, Field, Section, Seg, Sheet, useData, useNav, useToast } from './ui.tsx';

declare const React: typeof import('react');
const { useState, useMemo } = React;

export type WeekKey = 'this' | 'next';

export function weekRange(which: WeekKey, today = todayStr()): { start: string; end: string } {
  const start = which === 'this' ? weekStart(today) : addDays(weekStart(today), 7);
  return { start, end: addDays(start, 6) };
}

/** This week's goals are tasks spread evenly until a due date inside the week. */
export function weeklyGoals(start: string, end: string): Task[] {
  return store
    .all('task')
    .filter((t) => t.spread && t.due && t.due >= start && t.due <= end && t.status !== 'cancelled')
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

type HowOften = 'daily' | 'weekdays' | '3x' | '2x' | 'weekends';
const HOW_OFTEN: { value: HowOften; label: string }[] = [
  { value: 'daily', label: 'Every day' },
  { value: 'weekdays', label: 'Weekdays' },
  { value: '3x', label: '3× a week' },
  { value: '2x', label: '2× a week' },
  { value: 'weekends', label: 'Weekends' },
];
const HABIT_LENGTHS = [10, 20, 30, 45, 60].map((v) => ({ value: v, label: formatHours(v) }));
const GOAL_TIMES = [30, 60, 120, 180, 300, 480].map((v) => ({ value: v, label: formatHours(v) }));
const HABIT_IDEAS: { name: string; often: HowOften; minutes: number }[] = [
  { name: 'Read', often: 'daily', minutes: 20 },
  { name: 'Gym', often: '3x', minutes: 60 },
  { name: 'Revise', often: 'weekdays', minutes: 45 },
  { name: 'Walk', often: 'daily', minutes: 30 },
  { name: 'Stretch', often: 'daily', minutes: 10 },
];

function habitFrequency(often: HowOften): Pick<Habit, 'freq' | 'days' | 'times'> {
  switch (often) {
    case 'daily': return { freq: 'daily', days: null, times: null };
    case 'weekdays': return { freq: 'weekdays', days: [1, 2, 3, 4, 5], times: null };
    case 'weekends': return { freq: 'weekdays', days: [0, 6], times: null };
    case '3x': return { freq: 'times_per_week', days: null, times: 3 };
    case '2x': return { freq: 'times_per_week', days: null, times: 2 };
  }
}

const blockMinutes = (b: { start: number; end: number }) => Math.round((b.end - b.start) / 60_000);

/** Minutes the plan (today's saved plan plus the preview of later days) gives each task. */
function plannedMinutes(ahead: { plan: PlanResult }[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const { plan } of ahead) {
    for (const b of [...plan.blocks, ...plan.kept.filter((k) => k.status === 'planned' || k.status === 'in_progress')]) {
      if (b.taskId) out.set(b.taskId, (out.get(b.taskId) ?? 0) + blockMinutes(b));
    }
  }
  return out;
}

export function PlanWeek({ onBack }: { onBack: () => void }) {
  useData();
  const toast = useToast();
  const nav = useNav();
  const today = todayStr();
  const [which, setWhich] = useState<WeekKey>('this');
  const { start, end } = weekRange(which, today);
  const firstDay = start > today ? start : today;

  const [habitName, setHabitName] = useState('');
  const [often, setOften] = useState<HowOften>('daily');
  const [habitMinutes, setHabitMinutes] = useState(20);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalMinutes, setGoalMinutes] = useState(120);
  const [by, setBy] = useState('');
  const byDate = by >= firstDay && by <= end ? by : end;

  const [blocking, setBlocking] = useState<BlockedArea | 'new' | null>(null);
  const blocked = store.prefs().blocked;
  const habits = store.all('habit').filter((h) => h.status === 'active').sort((a, b) => a.rank - b.rank);
  const goals = weeklyGoals(start, end);
  const recorded = recordedMinutesByTask();
  const version = store.getVersion();
  const ahead = useMemo(() => planAhead(today, end, Date.now()), [version, today, end]);
  const planned = plannedMinutes(ahead);

  const addHabit = () => {
    const name = habitName.trim();
    if (!name) return toast('Give the habit a name, like Read or Gym');
    store.save({
      id: uid(), kind: 'habit', name: name.slice(0, 100), ...habitFrequency(often), interval: null, startDate: today, duration: habitMinutes,
      window: 'any', time: null, status: 'active', goalId: null, rank: nextRank(store.all('habit')), createdAt: nowIso(),
    });
    setHabitName('');
    toast(`${name} added. It’s in your planner.`);
  };
  const addGoal = () => {
    const title = goalTitle.trim();
    if (!title) return toast('Write what you want to get done');
    store.save({
      id: uid(), kind: 'task', title: title.slice(0, 300), priority: 2, status: 'planned', due: byDate, doDate: start > today ? start : null,
      estimate: goalMinutes, splittable: true, window: 'any', goalId: null, milestoneId: null, spread: true, completedAt: null, createdAt: nowIso(),
      history: [{ at: nowIso(), what: which === 'this' ? 'Added as a goal for this week' : 'Added as a goal for next week' }],
    });
    setGoalTitle('');
    toast(`${formatHours(goalMinutes)} of “${title}” spread across your week`);
  };
  const removeHabit = (h: Habit) => {
    store.save({ ...h, status: 'archived' });
    toast(`${h.name} removed`, () => store.save(h));
  };
  const removeGoal = (t: Task) => {
    store.remove(t.id);
    toast(`${t.title} removed`, () => store.save(t));
  };
  const toggleGoal = (t: Task) =>
    store.save(t.status === 'completed' ? { ...t, status: 'planned', completedAt: null } : { ...t, status: 'completed', completedAt: nowIso(), history: [{ at: nowIso(), what: 'Completed' }, ...t.history] });

  const days = enumerateDates(firstDay, end);
  const byOptions = [...days.slice(0, -1).map((d) => ({ value: d, label: dateLabel(d, { weekday: 'short' }) })), { value: end, label: 'End of week' }];
  const shortfalls = goals
    .filter((g) => g.status !== 'completed')
    .map((g) => ({ g, need: Math.max(0, (g.estimate ?? 0) - (recorded.get(g.id) ?? 0)), got: planned.get(g.id) ?? 0 }))
    .filter((x) => x.got + 5 < x.need);

  return (
    <div className="screen">
      <button type="button" className="back" onClick={onBack}>‹ Back</button>
      <header className="head">
        <div>
          <h1>Plan my week</h1>
          <p className="muted">{dateLabel(start)} – {dateLabel(end)}. Add what you want to do; ASCEND puts it in your planner around school, blocked time and your free time.</p>
        </div>
      </header>
      <Seg value={which} onChange={(v) => { setWhich(v); setBy(''); }} options={[{ value: 'this', label: 'This week' }, { value: 'next', label: 'Next week' }]} />

      <Section title="Habits" hint="Things you do regularly. Each one is planned on the right days.">
        {habits.length ? (
          <div className="group">
            {habits.map((h) => (
              <div key={h.id} className="row">
                <div className="row-main">
                  <div className="row-title">{h.name}</div>
                  <div className="row-sub">{describeFrequency(habitRule(h))}{h.duration ? ` · ${formatHours(h.duration)}` : ''}</div>
                </div>
                <button type="button" className="x" aria-label={`Remove ${h.name}`} onClick={() => removeHabit(h)}>✕</button>
              </div>
            ))}
          </div>
        ) : null}
        <div className="card composer">
          <input id="week-habit" className="input" maxLength={100} placeholder="e.g. Read" value={habitName} onChange={(e) => setHabitName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addHabit()} />
          {!habitName ? (
            <div className="chips">
              {HABIT_IDEAS.filter((i) => !habits.some((h) => h.name.toLowerCase() === i.name.toLowerCase())).map((i) => (
                <button key={i.name} type="button" className="chip" onClick={() => { setHabitName(i.name); setOften(i.often); setHabitMinutes(i.minutes); }}>+ {i.name}</button>
              ))}
            </div>
          ) : null}
          <div className="field"><span className="field-label">How often</span><Chips value={often} onChange={setOften} options={HOW_OFTEN} /></div>
          <div className="field"><span className="field-label">How long</span><Chips value={habitMinutes} onChange={setHabitMinutes} options={HABIT_LENGTHS} /></div>
          <Btn onClick={addHabit}>Add habit</Btn>
        </div>
      </Section>

      <Section title="This week’s goals" hint="What you want to get done, and roughly how long it takes. It’s spread across the days that are left.">
        {goals.length ? (
          <div className="group">
            {goals.map((g) => {
              const rec = recorded.get(g.id) ?? 0;
              const est = g.estimate ?? 0;
              return (
                <div key={g.id} className="row">
                  <Check checked={g.status === 'completed'} label={`${g.title} done`} onChange={() => toggleGoal(g)} />
                  <div className="row-main">
                    <div className={`row-title${g.status === 'completed' ? ' done' : ''}`}>{g.title}</div>
                    <div className="row-sub"><Bar value={est ? Math.min(1, rec / est) : null} />{formatHours(rec)} of {formatHours(est)} done · by {g.due === end ? 'end of week' : dateLabel(g.due!, { weekday: 'long' })}</div>
                  </div>
                  <button type="button" className="x" aria-label={`Remove ${g.title}`} onClick={() => removeGoal(g)}>✕</button>
                </div>
              );
            })}
          </div>
        ) : null}
        <div className="card composer">
          <input id="week-goal" className="input" maxLength={300} placeholder="e.g. Revise for my maths test" value={goalTitle} onChange={(e) => setGoalTitle(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addGoal()} />
          <div className="field"><span className="field-label">How much time this week</span><Chips value={goalMinutes} onChange={setGoalMinutes} options={GOAL_TIMES} /></div>
          {days.length > 1 ? <div className="field"><span className="field-label">Finish by</span><Chips value={byDate} onChange={setBy} options={byOptions} /></div> : null}
          <Btn onClick={addGoal}>Add goal</Btn>
        </div>
      </Section>

      <Section title="Busy times" action="Add" onAction={() => setBlocking('new')} hint="School, work, your morning routine: time that’s already taken. Nothing is planned over it.">
        {blocked.length ? (
          <div className="group">
            {[...blocked].sort((a, b) => a.from.localeCompare(b.from)).map((a) => (
              <div key={a.id} className="row row-btn" role="button" tabIndex={0} onClick={() => setBlocking(a)} onKeyDown={(e) => e.key === 'Enter' && setBlocking(a)}>
                <div className="row-main"><div className="row-title">{a.label}</div><div className="row-sub">{dayNames(a.days)} · {a.from}–{a.to}</div></div>
                <span className="chev" aria-hidden="true">›</span>
              </div>
            ))}
          </div>
        ) : <Btn kind="secondary" onClick={() => setBlocking('new')}>Add school, work or a routine</Btn>}
      </Section>

      <Section title="Your week" hint="This is what goes in your planner. It updates as you add things, and replans if your day changes.">
        {shortfalls.length ? (
          <div className="card warn-card">
            {shortfalls.map(({ g, need, got }) => (
              <span key={g.id}>Only {formatHours(got)} of the {formatHours(need)} for “{g.title}” fits before the deadline. Lower the time, move the deadline, or free up time in Profile.</span>
            ))}
          </div>
        ) : null}
        <WeekDays from={firstDay} to={end} onDay={() => nav.go('planner', 'week')} />
        <Btn full onClick={() => nav.go('planner', 'week')}>Open my planner</Btn>
      </Section>
      {blocking ? <BlockedSheet area={blocking === 'new' ? undefined : blocking} onClose={() => setBlocking(null)} /> : null}
    </div>
  );
}

interface DayItem { key: string; start: number; end: number; title: string; kind: 'blocked' | 'event' | 'task' | 'habit'; done: boolean }

/** A compact list of each day: blocked time, commitments, and what's planned (saved for today, previewed after). */
export function WeekDays({ from, to, onDay }: { from: string; to: string; onDay?: (date: string) => void }) {
  useData();
  const today = todayStr();
  const version = store.getVersion();
  const ahead = useMemo(() => (to > today ? planAhead(today, to, Date.now()) : []), [version, today, to]);
  const planFor = new Map(ahead.map((d) => [d.date, d.plan]));
  return (
    <div className="week-days">
      {enumerateDates(from, to).map((date) => {
        const items: DayItem[] = [
          ...blockedOn(date).map((w) => ({ key: w.key, start: w.start, end: w.end, title: w.title, kind: 'blocked' as const, done: false })),
          ...eventsOn(date).map((o) => ({ key: `e${o.event.id}`, start: o.start, end: o.end, title: o.event.title, kind: 'event' as const, done: false })),
        ];
        if (date <= today) {
          for (const b of blocksOn(date)) {
            if (b.type === 'break' || b.status === 'unplanned' || b.status === 'skipped') continue;
            items.push({ key: b.id, start: b.start, end: b.end, title: b.title, kind: b.type === 'habit' ? 'habit' : 'task', done: b.status === 'done' });
          }
        } else {
          for (const b of planFor.get(date)?.blocks ?? []) {
            if (b.kind === 'break') continue;
            items.push({ key: b.key, start: b.start, end: b.end, title: b.title, kind: b.kind, done: false });
          }
        }
        items.sort((a, b) => a.start - b.start);
        const work = items.filter((i) => i.kind === 'task' || i.kind === 'habit').reduce((m, i) => m + blockMinutes(i), 0);
        return (
          <div key={date} className={`week-day${date === today ? ' is-today' : ''}`} role={onDay ? 'button' : undefined} tabIndex={onDay ? 0 : undefined} onClick={onDay ? () => onDay(date) : undefined} onKeyDown={onDay ? (e) => e.key === 'Enter' && onDay(date) : undefined}>
            <div className="between">
              <strong>{date === today ? 'Today' : dateLabel(date, { weekday: 'long' })}</strong>
              <span className="muted small">{dateLabel(date, { day: 'numeric', month: 'short' })}{work ? ` · ${formatHours(work)} planned` : ''}</span>
            </div>
            {items.length ? (
              <ul className="week-items">
                {items.map((i) => (
                  <li key={i.key} className={`wi wi-${i.kind}${i.done ? ' is-done' : ''}`}>
                    <span className="wi-time">{clock(i.start)}</span>
                    <span className="wi-title">{i.title}</span>
                    <span className="wi-len">{formatHours(blockMinutes(i))}</span>
                  </li>
                ))}
              </ul>
            ) : <p className="muted small">Free</p>}
          </div>
        );
      })}
    </div>
  );
}

/** Home's summary of the week, and the way into Plan my week. */
export function WeekCard() {
  useData();
  const nav = useNav();
  const { start, end } = weekRange('this');
  const goals = weeklyGoals(start, end);
  const recorded = recordedMinutesByTask();
  const habits = store.all('habit').filter((h) => h.status === 'active').length;
  return (
    <div className="card">
      <div className="between">
        <div className="eyebrow">This week</div>
        {goals.length || habits ? <button type="button" className="link-btn" onClick={() => nav.open({ type: 'week', id: '' })}>Edit my week</button> : null}
      </div>
      {goals.length ? (
        <div className="week-goals">
          {goals.slice(0, 4).map((g) => {
            const rec = recorded.get(g.id) ?? 0;
            const est = g.estimate ?? 0;
            return (
              <div key={g.id} className="week-goal">
                <div className="between"><span className={g.status === 'completed' ? 'row-title done' : ''}>{g.title}</span><span className="muted small num">{formatHours(rec)} / {formatHours(est)}</span></div>
                <Bar value={g.status === 'completed' ? 1 : est ? Math.min(1, rec / est) : null} />
              </div>
            );
          })}
          {goals.length > 4 ? <span className="muted small">and {goals.length - 4} more</span> : null}
        </div>
      ) : (
        <>
          <p className="muted small">Add your habits and what you want to get done this week. ASCEND spreads it across your days for you.</p>
          <Btn onClick={() => nav.open({ type: 'week', id: '' })}>Plan my week</Btn>
        </>
      )}
    </div>
  );
}

// ───────────────────────────── busy times ─────────────────────────────

export function dayNames(days: number[]): string {
  const set = new Set(days);
  if (set.size === 7) return 'Every day';
  if (set.size === 5 && [1, 2, 3, 4, 5].every((d) => set.has(d))) return 'Weekdays';
  if (set.size === 2 && set.has(0) && set.has(6)) return 'Weekends';
  return DAYS.filter((d) => set.has(d.value)).map((d) => d.label).join(', ');
}

const BLOCKED_PRESETS: Omit<BlockedArea, 'id'>[] = [
  { label: 'Morning routine', days: [0, 1, 2, 3, 4, 5, 6], from: '06:30', to: '08:00' },
  { label: 'School', days: [1, 2, 3, 4, 5], from: '08:30', to: '15:30' },
  { label: 'Commute', days: [1, 2, 3, 4, 5], from: '15:30', to: '16:15' },
  { label: 'Dinner', days: [0, 1, 2, 3, 4, 5, 6], from: '18:30', to: '19:15' },
  { label: 'Wind down', days: [0, 1, 2, 3, 4, 5, 6], from: '21:30', to: '22:30' },
];

export function BlockedSheet({ area, onClose }: { area?: BlockedArea; onClose: () => void }) {
  const toast = useToast();
  const [label, setLabel] = useState(area?.label ?? '');
  const [days, setDays] = useState<number[]>(area?.days ?? [1, 2, 3, 4, 5]);
  const [from, setFrom] = useState(area?.from ?? '08:30');
  const [to, setTo] = useState(area?.to ?? '15:30');
  const [error, setError] = useState<string | null>(null);
  const preset = BLOCKED_PRESETS.find((x) => x.label === label)?.label ?? null;
  const save = () => {
    if (!label.trim()) return setError('Give it a name, like School or Morning routine');
    if (!days.length) return setError('Choose at least one day');
    if (!from || !to || to <= from) return setError('The end must be after the start');
    const p = store.prefs();
    const rec: BlockedArea = { id: area?.id ?? uid(), label: label.trim().slice(0, 60), days, from, to };
    store.save({ ...p, blocked: area ? p.blocked.map((x) => (x.id === area.id ? rec : x)) : [...p.blocked, rec] });
    toast(`${rec.label} blocked out. Your plan works around it.`);
    onClose();
  };
  return (
    <Sheet title={area ? 'Edit blocked time' : 'Block out time'} onClose={onClose} footer={<Btn full onClick={save}>Save</Btn>}>
      {!area ? (
        <div className="field">
          <span className="field-label">Quick start</span>
          <Chips value={preset} onChange={(v) => { const x = BLOCKED_PRESETS.find((b) => b.label === v); if (x) { setLabel(x.label); setDays(x.days); setFrom(x.from); setTo(x.to); setError(null); } }} options={BLOCKED_PRESETS.map((x) => ({ value: x.label, label: x.label }))} />
        </div>
      ) : null}
      <Field label="Name" error={error}><input id="blocked-label" className="input" maxLength={60} placeholder="School, Morning routine, Commute…" value={label} onChange={(e) => setLabel(e.target.value)} /></Field>
      <div className="field"><span className="field-label">Days</span><Chips value={days} onChange={(d) => setDays((cur) => (cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d]))} options={DAYS} /></div>
      <div className="grid2">
        <Field label="From"><input id="blocked-from" className="input" type="time" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input id="blocked-to" className="input" type="time" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
    </Sheet>
  );
}


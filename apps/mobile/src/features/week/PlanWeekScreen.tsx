import { describeFrequency, enumerateDates, formatHours } from '@ascend/domain';
import { router } from 'expo-router';
import { X } from 'lucide-react-native';
import { useState } from 'react';
import { View } from 'react-native';
import { useLive, useStore } from '@/data/DataProvider';
import type { Habit, Task } from '@/data/types';
import { ValidationError } from '@/data/validation';
import { archiveHabit, toRule } from '@/features/habits/repo';
import { planAhead, recordedMinutesByTask } from '@/features/planner/schedule';
import { AVAILABILITY_LABELS, BLOCKING_KINDS, groupAvailability, listAvailability } from '@/features/settings/repo';
import { completeTask, deleteTask, reopenTask, restoreTask } from '@/features/tasks/repo';
import { useToday, useUserContext } from '@/hooks/useUser';
import { Button, Card, Checkbox, Chip, ChipGroup, Group, IconButton, ListRow, ProgressBar, Screen, Section, SegmentedControl, Text, TextField, formatDateLabel, space, useToast } from '@/ui';
import { GOAL_TIMES, HABIT_IDEAS, HABIT_LENGTHS, HOW_OFTEN, addWeekGoal, addWeekHabit, listWeekGoals, plannedMinutesByTask, weekRange, type HowOften, type WeekKey } from './repo';
import { WeekDays } from './WeekDays';

const weekdayName = (d: string, style: 'long' | 'short' = 'long') => new Date(`${d}T12:00:00`).toLocaleDateString(undefined, { weekday: style });

/** One screen to set up the week: habits, this week's goals, busy times, and the resulting plan. */
export function PlanWeekScreen() {
  const store = useStore();
  const toast = useToast();
  const ctx = useUserContext();
  const { today } = useToday(ctx.timeZone);
  const [which, setWhich] = useState<WeekKey>('this');
  const week = weekRange(which, today, ctx.weekStartsOn);
  const firstDay = week.start > today ? week.start : today;

  const [habitName, setHabitName] = useState('');
  const [often, setOften] = useState<HowOften>('daily');
  const [habitMinutes, setHabitMinutes] = useState(20);
  const [goalTitle, setGoalTitle] = useState('');
  const [goalMinutes, setGoalMinutes] = useState(120);
  const [by, setBy] = useState('');
  const byDate = by >= firstDay && by <= week.end ? by : week.end;

  const data = useLive(
    async (s) => {
      const [habits, goals, windows] = await Promise.all([
        s.list<Habit>('habits', { where: "status = 'active'", orderBy: 'rank COLLATE BINARY' }),
        listWeekGoals(s, week),
        listAvailability(s),
      ]);
      const recorded = goals.length ? await recordedMinutesByTask(s, goals.map((g) => g.id)) : new Map<string, number>();
      const planned = goals.length ? plannedMinutesByTask(await planAhead(s, today, week.end, Date.now())) : new Map<string, number>();
      return { habits, goals, recorded, planned, busy: groupAvailability(windows).filter((g) => BLOCKING_KINDS.includes(g.kind)) };
    },
    [week.start, week.end, today],
    ['habits', 'habit_logs', 'tasks', 'schedule_blocks', 'focus_sessions', 'availability_windows', 'calendar_events', 'user_preferences'],
  );
  const d = data.data;
  const fail = (e: unknown) => toast.show(e instanceof ValidationError ? Object.values(e.fields)[0] ?? e.message : e instanceof Error ? e.message : String(e), { kind: 'error' });

  const addHabit = () => {
    const name = habitName.trim();
    if (!name) return toast.show('Give the habit a name, like Read or Gym', { kind: 'error' });
    addWeekHabit(store, { name, often, minutes: habitMinutes }, today)
      .then(() => { setHabitName(''); toast.show(`${name} added. It’s in your planner.`); })
      .catch(fail);
  };
  const addGoal = () => {
    const title = goalTitle.trim();
    if (!title) return toast.show('Write what you want to get done', { kind: 'error' });
    addWeekGoal(store, { title, minutes: goalMinutes, by: byDate, week }, today)
      .then(() => { setGoalTitle(''); toast.show(`${formatHours(goalMinutes)} of “${title}” spread across your week`); })
      .catch(fail);
  };
  const removeHabit = (h: Habit) =>
    archiveHabit(store, h.id)
      .then(() => toast.show(`${h.name} removed`, { action: { label: 'Undo', onPress: () => void store.update('habits', h.id, { status: 'active' }) } }))
      .catch(fail);
  const removeGoal = (t: Task) =>
    deleteTask(store, t.id)
      .then(() => toast.show(`${t.title} removed`, { action: { label: 'Undo', onPress: () => void restoreTask(store, t.id) } }))
      .catch(fail);
  const toggleGoal = (t: Task) => (t.status === 'completed' ? reopenTask(store, t.id) : completeTask(store, t.id, today).then(() => undefined)).catch(fail);

  const days = enumerateDates(firstDay, week.end);
  const byOptions = [...days.slice(0, -1).map((x) => ({ value: x, label: weekdayName(x, 'short') })), { value: week.end, label: 'End of week' }];
  const shortfalls = (d?.goals ?? [])
    .filter((g) => g.status !== 'completed')
    .map((g) => ({ g, need: Math.max(0, (g.estimated_minutes ?? 0) - (d?.recorded.get(g.id) ?? 0)), got: d?.planned.get(g.id) ?? 0 }))
    .filter((x) => x.got + 5 < x.need);

  return (
    <Screen edges="none" keyboard>
      <Text variant="callout" tone="secondary">
        {formatDateLabel(week.start)} – {formatDateLabel(week.end)}. Add what you want to do; ASCEND puts it in your planner around school, busy times and your free time.
      </Text>
      <SegmentedControl segments={[{ value: 'this', label: 'This week' }, { value: 'next', label: 'Next week' }]} value={which} onChange={(v) => { setWhich(v); setBy(''); }} />

      <Section title="Habits" hint="Things you do regularly. Each one is planned on the right days.">
        {d?.habits.length ? (
          <Group>
            {d.habits.map((h) => (
              <ListRow key={h.id} title={h.name} subtitle={`${describeFrequency(toRule(h))}${h.duration_minutes ? ` · ${formatHours(h.duration_minutes)}` : ''}`} trailing={<IconButton icon={X} label={`Remove ${h.name}`} onPress={() => void removeHabit(h)} />} />
            ))}
          </Group>
        ) : null}
        <Card style={{ gap: space.md }}>
          <TextField value={habitName} onChangeText={setHabitName} placeholder="e.g. Read" accessibilityLabel="New habit" maxLength={120} returnKeyType="done" onSubmitEditing={addHabit} />
          {!habitName ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
              {HABIT_IDEAS.filter((i) => !d?.habits.some((h) => h.name.toLowerCase() === i.name.toLowerCase())).map((i) => (
                <Chip key={i.name} label={`+ ${i.name}`} onPress={() => { setHabitName(i.name); setOften(i.often); setHabitMinutes(i.minutes); }} />
              ))}
            </View>
          ) : null}
          <Text variant="captionStrong" tone="secondary">How often</Text>
          <ChipGroup options={HOW_OFTEN} value={often} onChange={setOften} />
          <Text variant="captionStrong" tone="secondary">How long</Text>
          <ChipGroup options={HABIT_LENGTHS.map((m) => ({ value: m, label: formatHours(m) }))} value={habitMinutes} onChange={setHabitMinutes} />
          <Button label="Add habit" onPress={addHabit} />
        </Card>
      </Section>

      <Section title={which === 'this' ? 'This week’s goals' : 'Next week’s goals'} hint="What you want to get done, and roughly how long it takes. It’s spread across the days that are left.">
        {d?.goals.length ? (
          <Group>
            {d.goals.map((g) => {
              const rec = d.recorded.get(g.id) ?? 0;
              const est = g.estimated_minutes ?? 0;
              return (
                <ListRow
                  key={g.id}
                  leading={<Checkbox checked={g.status === 'completed'} label={`${g.title} done`} onToggle={() => void toggleGoal(g)} />}
                  title={g.title}
                  muted={g.status === 'completed'}
                  subtitle={`${formatHours(rec)} of ${formatHours(est)} done · by ${g.due_date === week.end ? 'end of week' : weekdayName(g.due_date!)}`}
                  trailing={<IconButton icon={X} label={`Remove ${g.title}`} onPress={() => void removeGoal(g)} />}
                />
              );
            })}
          </Group>
        ) : null}
        <Card style={{ gap: space.md }}>
          <TextField value={goalTitle} onChangeText={setGoalTitle} placeholder="e.g. Revise for my maths test" accessibilityLabel="New goal for the week" maxLength={300} returnKeyType="done" onSubmitEditing={addGoal} />
          <Text variant="captionStrong" tone="secondary">How much time</Text>
          <ChipGroup options={GOAL_TIMES.map((m) => ({ value: m, label: formatHours(m) }))} value={goalMinutes} onChange={setGoalMinutes} />
          {days.length > 1 ? (
            <>
              <Text variant="captionStrong" tone="secondary">Finish by</Text>
              <ChipGroup options={byOptions} value={byDate} onChange={setBy} />
            </>
          ) : null}
          <Button label="Add goal" onPress={addGoal} />
        </Card>
      </Section>

      <Section title="Busy times" action="Edit" onAction={() => router.push('/(app)/settings/hours')} hint="School, work, your morning routine: time that’s already taken. Nothing is planned over it.">
        {d?.busy.length ? (
          <Group>
            {d.busy.map((b) => (
              <ListRow key={b.key} title={b.label ?? AVAILABILITY_LABELS[b.kind].label} subtitle={`${b.start}–${b.end}`} chevron onPress={() => router.push('/(app)/settings/hours')} />
            ))}
          </Group>
        ) : (
          <Button label="Add school, work or a routine" variant="secondary" onPress={() => router.push('/(app)/settings/hours')} />
        )}
      </Section>

      <Section title="Your week" hint="This is what goes in your planner. It updates as you add things, and replans if your day changes.">
        {shortfalls.map(({ g, need, got }) => (
          <Card key={g.id}>
            <Text variant="callout">Only {formatHours(got)} of the {formatHours(need)} for “{g.title}” fits before its deadline. Lower the time, move the deadline, or free up some time.</Text>
          </Card>
        ))}
        <WeekDays from={firstDay} to={week.end} />
        <Button label="Open my planner" onPress={() => router.push({ pathname: '/(tabs)/planner', params: { tab: 'calendar', view: 'week' } })} />
      </Section>
    </Screen>
  );
}

import { enumerateDates, formatHours } from '@ascend/domain';
import { Pressable, StyleSheet, View } from 'react-native';
import { useLive } from '@/data/DataProvider';
import type { ScheduleBlock } from '@/data/types';
import { occurrencesInRange } from '@/features/planner/events';
import { planAhead } from '@/features/planner/schedule';
import { clock } from '@/features/planner/Timeline';
import { blockedTimeOn } from '@/features/settings/repo';
import { useToday, useUserContext } from '@/hooks/useUser';
import { LoadingState, Text, radius, space, useTheme } from '@/ui';

interface DayItem {
  key: string;
  start: number;
  end: number;
  title: string;
  kind: 'blocked' | 'event' | 'task' | 'habit';
  done: boolean;
}

const WATCHED = ['tasks', 'habits', 'habit_logs', 'schedule_blocks', 'calendar_events', 'availability_windows', 'user_preferences', 'focus_sessions'];
const mins = (i: { start: number; end: number }) => Math.round((i.end - i.start) / 60_000);

/**
 * Each day from `from` to `to`: blocked time, commitments, and what's planned — today's saved plan,
 * and for later days the scheduler's preview (which updates as things change).
 */
export function WeekDays({ from, to, onPick }: { from: string; to: string; onPick?: (date: string) => void }) {
  const ctx = useUserContext();
  const { today } = useToday(ctx.timeZone);
  const { colors } = useTheme();
  const data = useLive(
    async (s) => {
      const [ahead, saved, events] = await Promise.all([
        to > today ? planAhead(s, today, to, Date.now()) : Promise.resolve([]),
        s.list<ScheduleBlock>('schedule_blocks', { where: "block_date BETWEEN ? AND ? AND status NOT IN ('unplanned','skipped') AND kind != 'break'", params: [from, to] }),
        occurrencesInRange(s, from, to, ctx.timeZone),
      ]);
      const days = enumerateDates(from, to);
      const blocked = await Promise.all(days.map((d) => blockedTimeOn(s, d, ctx.timeZone)));
      return days.map((date, i) => {
        const items: DayItem[] = [
          ...blocked[i]!.map((w) => ({ key: `w${w.key}`, start: w.start, end: w.end, title: w.title, kind: 'blocked' as const, done: false })),
          ...events.filter((o) => o.date === date && !o.event.all_day).map((o) => ({ key: `e${o.key}`, start: o.start, end: o.end, title: o.event.title, kind: 'event' as const, done: false })),
        ];
        if (date <= today) {
          for (const b of saved.filter((x) => x.block_date === date)) {
            items.push({ key: b.id, start: Date.parse(b.starts_at), end: Date.parse(b.ends_at), title: b.title, kind: b.kind === 'habit' ? 'habit' : 'task', done: b.status === 'done' });
          }
        } else {
          for (const b of ahead.find((d) => d.date === date)?.plan.blocks ?? []) {
            if (b.kind !== 'break') items.push({ key: b.key, start: b.start, end: b.end, title: b.title, kind: b.kind, done: false });
          }
        }
        items.sort((a, b) => a.start - b.start);
        return { date, items };
      });
    },
    [from, to, today, ctx.timeZone],
    WATCHED,
  );
  if (!data.data) return <LoadingState />;
  const edge = { blocked: colors.border, event: colors.textTertiary, task: colors.accent, habit: colors.success };
  return (
    <View style={{ gap: space.sm }}>
      {data.data.map(({ date, items }) => {
        const work = items.filter((i) => i.kind === 'task' || i.kind === 'habit').reduce((m, i) => m + mins(i), 0);
        const label = date === today ? 'Today' : new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long' });
        return (
          <Pressable
            key={date}
            accessibilityRole={onPick ? 'button' : undefined}
            accessibilityLabel={`${label}: ${items.length ? items.map((i) => `${clock(i.start, ctx.timeZone)} ${i.title}`).join(', ') : 'free'}`}
            disabled={!onPick}
            onPress={() => onPick?.(date)}
            style={({ pressed }) => [styles.day, { backgroundColor: pressed ? colors.surfacePressed : colors.surface, borderColor: date === today ? colors.accent : colors.border }]}
          >
            <View style={styles.head}>
              <Text variant="bodyStrong">{label}</Text>
              <Text variant="caption" tone="secondary">
                {new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
                {work ? ` · ${formatHours(work)} planned` : ''}
              </Text>
            </View>
            {items.length ? (
              items.map((i) => (
                <View key={i.key} style={[styles.item, { borderLeftColor: edge[i.kind], borderStyle: i.kind === 'blocked' ? 'dashed' : 'solid' }]}>
                  <Text variant="caption" tone="secondary" tabular style={styles.time}>{clock(i.start, ctx.timeZone)}</Text>
                  <Text
                    variant="callout"
                    tone={i.kind === 'blocked' || i.done ? 'tertiary' : i.kind === 'event' ? 'secondary' : 'primary'}
                    numberOfLines={1}
                    style={[{ flex: 1 }, i.done ? { textDecorationLine: 'line-through' } : null]}
                  >
                    {i.title}
                  </Text>
                  <Text variant="caption" tone="tertiary" tabular>{formatHours(mins(i))}</Text>
                </View>
              ))
            ) : (
              <Text variant="caption" tone="tertiary">Free</Text>
            )}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  day: { borderWidth: StyleSheet.hairlineWidth, borderRadius: radius.lg, padding: space.md, gap: space.xs },
  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 2 },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.sm, borderLeftWidth: 3, paddingLeft: space.sm, minHeight: 22 },
  time: { width: 44 },
});

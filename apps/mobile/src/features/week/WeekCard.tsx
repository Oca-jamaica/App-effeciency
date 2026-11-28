import { formatHours } from '@ascend/domain';
import { router } from 'expo-router';
import { View } from 'react-native';
import { useLive } from '@/data/DataProvider';
import { recordedMinutesByTask } from '@/features/planner/schedule';
import { useToday, useUserContext } from '@/hooks/useUser';
import { Button, Card, ProgressBar, Row, Text, space } from '@/ui';
import { listWeekGoals, weekRange } from './repo';

/** Home's summary of the week's goals, and the way into Plan my week. */
export function WeekCard() {
  const ctx = useUserContext();
  const { today } = useToday(ctx.timeZone);
  const week = weekRange('this', today, ctx.weekStartsOn);
  const data = useLive(
    async (s) => {
      const goals = await listWeekGoals(s, week);
      const recorded = goals.length ? await recordedMinutesByTask(s, goals.map((g) => g.id)) : new Map<string, number>();
      const habits = (await s.query<{ n: number }>("SELECT COUNT(*) AS n FROM habits WHERE deleted_at IS NULL AND status = 'active'"))[0]?.n ?? 0;
      return { goals, recorded, habits };
    },
    [week.start, week.end],
    ['tasks', 'habits', 'schedule_blocks', 'focus_sessions'],
  );
  if (!data.data) return null;
  const { goals, recorded, habits } = data.data;
  const open = () => router.push('/(app)/plan-week');
  return (
    <Card style={{ gap: space.md }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Text variant="captionStrong" tone="tertiary">THIS WEEK</Text>
        {goals.length || habits ? <Text variant="captionStrong" tone="accent" onPress={open} accessibilityRole="button">Edit my week</Text> : null}
      </Row>
      {goals.length ? (
        goals.slice(0, 4).map((g) => {
          const rec = recorded.get(g.id) ?? 0;
          const est = g.estimated_minutes ?? 0;
          return (
            <View key={g.id} style={{ gap: 6 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text variant="callout" tone={g.status === 'completed' ? 'tertiary' : 'primary'} numberOfLines={1} style={{ flex: 1 }}>{g.title}</Text>
                <Text variant="caption" tone="secondary" tabular>{formatHours(rec)} / {formatHours(est)}</Text>
              </Row>
              <ProgressBar value={g.status === 'completed' ? 1 : est ? Math.min(1, rec / est) : null} />
            </View>
          );
        })
      ) : (
        <>
          <Text variant="callout" tone="secondary">Add your habits and what you want to get done this week. ASCEND spreads it across your days for you.</Text>
          <Button label="Plan my week" onPress={open} />
        </>
      )}
    </Card>
  );
}

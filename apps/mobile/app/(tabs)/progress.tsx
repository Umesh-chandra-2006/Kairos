import { ActivityIndicator, View } from "react-native";
import { api } from "../../src/api";
import { Heatmap, SkillRadar } from "../../src/charts";
import { useSession } from "../../src/session";
import { TourTarget } from "../../src/Tour";
import { Button, Card, Screen, Stat, T } from "../../src/ui";
import { useOnFocus } from "../../src/useOnFocus";

const loadProgress = () => api.progress();

export default function ProgressScreen() {
  const { path } = useSession();
  const { data, error, reload } = useOnFocus(loadProgress);
  const streak = path?.progress.streak ?? 0;

  return (
    <Screen tab>
      <View style={{ gap: 4 }}>
        <T variant="eyebrow">Consistency</T>
        <T variant="title">{streak > 0 ? `You're on a ${streak}-day streak.` : "Start a new streak today."}</T>
      </View>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stat value={streak} label="current streak" gold />
        <Stat value={path?.progress.longestStreak ?? 0} label="longest streak" />
      </View>

      {error && (
        <Card>
          <T variant="error">{error}</T>
          <Button label="Try again" onPress={reload} />
        </Card>
      )}
      {!data && !error && <ActivityIndicator />}
      {data && (
        <>
          <TourTarget tab="progress">
            <Card>
              <T variant="eyebrow">Skill radar</T>
              <SkillRadar skills={data.skills} />
            </Card>
          </TourTarget>
          <Card>
            <T variant="eyebrow">Practice days</T>
            <T variant="hint">The last 18 weeks. Gold is a day you did a rep.</T>
            <Heatmap activeDates={data.activeDates} today={data.today} />
          </Card>
        </>
      )}
    </Screen>
  );
}

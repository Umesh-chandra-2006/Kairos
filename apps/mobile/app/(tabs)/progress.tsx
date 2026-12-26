import { ActivityIndicator, View } from "react-native";
import { SKILLS, type ProgressOverview } from "@kairos/shared";
import { api } from "../../src/api";
import { Heatmap, SkillRadar } from "../../src/charts";
import { useSession } from "../../src/session";
import { Button, Card, Screen, Stat, T } from "../../src/ui";
import { useOnFocus } from "../../src/useOnFocus";

const loadProgress = () => api.progress();

/** One sentence about change, only once there are enough reps to compare. */
function trendLine(skills: ProgressOverview["skills"]): string | null {
  const moving = (trend: "up" | "down") => SKILLS.filter((s) => skills[s].trend === trend).join(" and ");
  const up = moving("up");
  const down = moving("down");
  if (up && down) return `Your ${up} is going up. Your ${down} has slipped a little.`;
  if (up) return `Your ${up} is going up.`;
  if (down) return `Your ${down} has slipped a little lately.`;
  return null;
}

export default function ProgressScreen() {
  const { path } = useSession();
  const { data, error, reload } = useOnFocus(loadProgress);
  const streak = path?.progress.streak ?? 0;
  const trend = data && trendLine(data.skills);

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
          <Card>
            <T variant="eyebrow">Skill radar</T>
            <T variant="hint">
              {data.skills.gradedTakes > 0
                ? "Where you stand, from your last 5 graded reps. The outer ring is Strong."
                : "Your first graded rep fills this in."}
            </T>
            <SkillRadar skills={data.skills} />
            {trend && <T>{trend}</T>}
          </Card>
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

import { ActivityIndicator, View } from "react-native";
import { useRouter } from "expo-router";
import { findLesson, type PathLesson } from "@kairos/shared";
import { useSession } from "../session";
import { BandChip, Button, Card, Row, Screen, T, useTheme } from "../ui";

function Stat({ value, label }: { value: number; label: string }) {
  return (
    <Card style={{ flex: 1, alignItems: "center", padding: 12, gap: 0 }}>
      <T variant="title">{value}</T>
      <T variant="hint">{label}</T>
    </Card>
  );
}

function LessonRow({ lesson, isToday, onStart }: { lesson: PathLesson; isToday: boolean; onStart: () => void }) {
  const t = useTheme();
  const locked = lesson.status === "locked";
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <T variant={locked ? "muted" : "body"}>{lesson.status === "done" ? "✓" : locked ? "🔒" : "●"}</T>
        <T variant={locked ? "muted" : "body"} style={{ flex: 1, fontWeight: isToday ? "600" : "400" }}>
          {locked ? `Rep ${lesson.order}` : lesson.prompt}
        </T>
      </View>
      {lesson.latest && (
        <Row>
          <BandChip label="Content" band={lesson.latest.contentBand} />
          <BandChip label="Structure" band={lesson.latest.structureBand} />
          <BandChip label="Delivery" band={lesson.latest.deliveryBand} />
        </Row>
      )}
      {!locked && <Button small label={lesson.status === "done" ? "Try again" : "Start"} onPress={onStart} />}
    </View>
  );
}

export function HomeView() {
  const router = useRouter();
  const t = useTheme();
  const { user, path, pathError, reloadPath } = useSession();

  if (!path) {
    return (
      <Screen scroll={false}>
        <View style={{ flex: 1, justifyContent: "center", gap: 16 }}>
          {pathError ? (
            <>
              <T variant="error" style={{ textAlign: "center" }}>
                {pathError}
              </T>
              <Button label="Try again" onPress={() => void reloadPath()} />
            </>
          ) : (
            <ActivityIndicator />
          )}
        </View>
      </Screen>
    );
  }

  const today = path.today.lessonId ? findLesson(path, path.today.lessonId) : null;
  const startRep = (lessonId: number) => router.push({ pathname: "/rep/[lessonId]", params: { lessonId: String(lessonId) } });

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <T variant="heading" style={{ fontSize: 22 }}>
          Kairos
        </T>
        <Button kind="link" label="Settings" onPress={() => router.push("/settings")} />
      </View>

      <View style={{ flexDirection: "row", gap: 8 }}>
        <Stat value={path.progress.streak} label="day streak" />
        <Stat value={path.progress.xp} label="XP" />
        <Stat value={path.progress.freezesRemaining} label="streak freeze" />
      </View>

      {today && (
        <Card style={{ borderColor: t.primary }}>
          <T variant="eyebrow">
            {path.today.repDone ? "Done for today" : path.today.courseComplete ? "Today's practice" : "Today's rep"} · {today.unit.skill}
          </T>
          <T variant="prompt">{today.lesson.prompt}</T>
          <Button
            kind="primary"
            label={path.today.repDone ? "Try it again" : "Start today's rep"}
            onPress={() => startRep(today.lesson.id)}
          />
          {path.today.repDone && (
            <T variant="hint">
              Nice work, {user?.name}.{" "}
              {path.today.courseComplete ? "You have finished every rep in this course." : "Your next rep unlocks tomorrow."}
            </T>
          )}
        </Card>
      )}

      <T variant="heading">{path.course.title}</T>
      {path.units.map((unit) => (
        <Card key={unit.id}>
          <T variant="eyebrow">Unit {unit.order}</T>
          <T variant="heading">{unit.skill}</T>
          <T variant="muted">Tip: {unit.tip}</T>
          {unit.gradedTakes >= 2 && (
            <Button
              small
              label="Hear your progress"
              onPress={() => router.push({ pathname: "/replay/[unitId]", params: { unitId: String(unit.id) } })}
            />
          )}
          <View>
            {unit.lessons.map((lesson) => (
              <LessonRow
                key={lesson.id}
                lesson={lesson}
                isToday={lesson.id === path.today.lessonId}
                onStart={() => startRep(lesson.id)}
              />
            ))}
          </View>
        </Card>
      ))}
    </Screen>
  );
}

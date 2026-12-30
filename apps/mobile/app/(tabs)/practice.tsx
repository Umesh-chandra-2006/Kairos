import { useCallback, useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { LOCKED_REP_TEXT, type PathLesson, type PathUnit } from "@kairos/shared";
import { Player } from "../../src/Player";
import { PathPending } from "../../src/screens/PathPending";
import { useSession } from "../../src/session";
import { TourTarget } from "../../src/Tour";
import { BandChip, Button, Card, Chevron, fonts, LockIcon, Row, Screen, T, Toast, useTheme } from "../../src/ui";

function Mark({ lesson }: { lesson: PathLesson }) {
  const t = useTheme();
  const { status, order } = lesson;
  const color = status === "done" ? t.success : status === "available" ? t.primary : t.line;
  return (
    <View
      style={{
        width: 27,
        height: 27,
        borderRadius: 14,
        borderWidth: 1.5,
        borderColor: color,
        backgroundColor: status === "done" ? color : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {status === "locked" ? (
        <LockIcon />
      ) : (
        <T style={{ fontFamily: fonts.bodyBold, fontSize: 12, lineHeight: 16, color: status === "done" ? t.bg : color }}>{status === "done" ? "✓" : order}</T>
      )}
    </View>
  );
}

interface RowProps {
  lesson: PathLesson;
  onStart: () => void;
  onOpenTake: (takeId: number) => void;
  onLocked: () => void;
}

function RepRow({ lesson, onStart, onOpenTake, onLocked }: RowProps) {
  const t = useTheme();
  const [listening, setListening] = useState(false);
  const { status, latestTake: take } = lesson;
  const line = { flexDirection: "row" as const, gap: 11, paddingVertical: 12, borderTopWidth: 1, borderTopColor: t.line };
  if (status === "locked") {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${lesson.name}, not available yet`}
        onPress={onLocked}
        style={({ pressed }) => ({ ...line, alignItems: "center", opacity: pressed ? 0.7 : 1 })}
      >
        <Mark lesson={lesson} />
        <T variant="muted" strong style={{ flex: 1 }}>
          {lesson.name}
        </T>
      </Pressable>
    );
  }
  return (
    <View style={line}>
      <Mark lesson={lesson} />
      <View style={{ flex: 1, gap: 9 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 27 }}>
          {take ? (
            <Pressable
              accessibilityRole="button"
              hitSlop={8}
              onPress={() => onOpenTake(take.id)}
              style={({ pressed }) => ({ flex: 1, flexDirection: "row", alignItems: "center", gap: 10, opacity: pressed ? 0.7 : 1 })}
            >
              <T strong style={{ flex: 1 }}>
                {lesson.name}
              </T>
              <Chevron />
            </Pressable>
          ) : (
            <T strong style={{ flex: 1 }}>
              {lesson.name}
            </T>
          )}
          {status === "available" && <Button small kind="primary" label="Start" onPress={onStart} />}
        </View>
        {take && (
          <Row>
            <BandChip label="Content" band={take.contentBand} missing="no grade yet" />
            <BandChip label="Structure" band={take.structureBand} missing="no grade yet" />
            <BandChip label="Delivery" band={take.deliveryBand} missing="not measured" />
          </Row>
        )}
        {status === "done" && (
          <Row>
            {take?.hasAudio && !listening && <Button small label="▶ Listen" onPress={() => setListening(true)} />}
            <Button small label="Try again" onPress={onStart} />
          </Row>
        )}
        {take && listening && (
          <Player key={take.id} takeId={take.id} durationSec={take.durationSec} hasAudio={take.hasAudio} log={{ source: "practice" }} autoPlay />
        )}
      </View>
    </View>
  );
}

function UnitCard({ unit, children }: { unit: PathUnit; children: ReactNode }) {
  const [tip, setTip] = useState(false);
  const done = unit.lessons.filter((l) => l.status === "done").length;
  return (
    <Card style={{ gap: 8 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <T variant="eyebrow">Unit {unit.order}</T>
        <T variant="hint">
          {done} of {unit.lessons.length} done
        </T>
      </View>
      <T variant="heading">{unit.skill}</T>
      <View>
        <T variant="hint" numberOfLines={tip ? undefined : 2}>
          Tip: {unit.tip}
        </T>
        <Button kind="link" left label={tip ? "Less" : "More"} onPress={() => setTip(!tip)} />
      </View>
      <View>{children}</View>
    </Card>
  );
}

/** Every unit and rep of the course: start the open one, try a finished one again, listen. */
export default function PracticeScreen() {
  const router = useRouter();
  const { path } = useSession();
  const [locked, setLocked] = useState<string | null>(null);
  const close = useCallback(() => setLocked(null), []);
  if (!path) return <PathPending />;

  const card = (unit: PathUnit) => (
    <UnitCard key={unit.id} unit={unit}>
      {unit.lessons.map((lesson) => (
        <RepRow
          key={lesson.id}
          lesson={lesson}
          onStart={() => router.push({ pathname: "/rep/[lessonId]", params: { lessonId: String(lesson.id) } })}
          onOpenTake={(takeId) => router.push({ pathname: "/take/[takeId]", params: { takeId: String(takeId) } })}
          onLocked={() => setLocked(lesson.name)}
        />
      ))}
    </UnitCard>
  );
  const [first, ...rest] = path.units;
  return (
    <View style={{ flex: 1 }}>
      <Screen tab>
        <View style={{ gap: 4 }}>
          <T variant="eyebrow">{path.course.title}</T>
          <T variant="title">Practice</T>
        </View>
        {first && <TourTarget tab="practice">{card(first)}</TourTarget>}
        {rest.map(card)}
      </Screen>
      {locked && <Toast title={locked} text={LOCKED_REP_TEXT} onClose={close} />}
    </View>
  );
}

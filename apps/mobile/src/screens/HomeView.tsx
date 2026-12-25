import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { findLesson, type PathLesson } from "@kairos/shared";
import { errorMessage, submitTake } from "../api";
import { useSession } from "../session";
import { loadUnsent, removeUnsent, seenHeldTakes, type UnsentRecording } from "../unsent";
import { BandChip, Button, Card, Row, Screen, T, useTheme } from "../ui";

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toDateString().slice(0, 10);
}

/** A recording the server has not answered for yet (kept on this phone), with a button to send it. */
function UnsentCard({ userId, onSent }: { userId: number; onSent: (takeId: number | null, message?: string) => void }) {
  const t = useTheme();
  const [unsent, setUnsent] = useState<UnsentRecording | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useFocusEffect(
    useCallback(() => {
      void loadUnsent(userId).then(setUnsent);
    }, [userId]),
  );

  if (!unsent) return null;
  const recording = unsent;

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await submitTake(recording.lessonId, recording.uri, recording.clientKey);
      await removeUnsent(recording.clientKey);
      setUnsent(await loadUnsent(userId));
      onSent(result.status === "retry" ? null : result.take.id, result.status === "retry" ? result.message : undefined);
    } catch (err) {
      // The rep screen may have finished sending it in the meantime.
      const waiting = await loadUnsent(userId);
      if (waiting?.clientKey === recording.clientKey) {
        setError(errorMessage(err));
      } else {
        setUnsent(waiting);
        onSent(null);
      }
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    await removeUnsent(recording.clientKey);
    setUnsent(await loadUnsent(userId));
  }

  return (
    <Card style={{ borderColor: t.primary }}>
      <T variant="eyebrow">Not sent yet</T>
      <T>
        Kairos has not finished with your recording from {new Date(recording.savedAt).toLocaleString()}. It is saved on this phone.
      </T>
      {error && <T variant="error">{error}</T>}
      <Button kind="primary" label={busy ? "Sending…" : "Send it now"} busy={busy} onPress={() => void send()} />
      <Button kind="link" label="Delete it" disabled={busy} onPress={() => void discard()} />
    </Card>
  );
}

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
  const [notice, setNotice] = useState<string | null>(null);
  const [seen, setSeen] = useState<Set<number> | null>(null);

  // Re-read on every return to this screen: opening a "Feedback ready" rep marks it seen.
  useFocusEffect(
    useCallback(() => {
      void seenHeldTakes().then(setSeen);
    }, []),
  );
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 15_000);
    return () => clearTimeout(timer);
  }, [notice]);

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
  const openTake = (takeId: number) => router.push({ pathname: "/take/[takeId]", params: { takeId: String(takeId) } });
  const ready = seen ? path.heldTakes.filter((h) => h.status === "graded" && !seen.has(h.takeId)) : [];
  const waiting = path.heldTakes.filter((h) => h.status === "pending");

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

      {user && (
        <UnsentCard
          userId={user.id}
          onSent={(takeId, message) => {
            void reloadPath();
            if (takeId !== null) openTake(takeId);
            else setNotice(message ?? null);
          }}
        />
      )}
      {notice && (
        <Card>
          <T>{notice}</T>
          <T variant="hint">That recording was not graded and does not count against you.</T>
        </Card>
      )}

      {ready.map((held) => (
        <Card key={held.takeId} style={{ borderColor: t.bands.strong.fg }}>
          <T variant="eyebrow">Feedback ready</T>
          <T>Your full feedback for the rep on {shortDate(held.date)} is ready.</T>
          <Button kind="primary" label="See it" onPress={() => openTake(held.takeId)} />
        </Card>
      ))}
      {waiting.length > 0 && (
        <T variant="hint">
          Feedback on what you said in {waiting.length === 1 ? "your last rep" : `${waiting.length} reps`} is on its way. Your streak
          already counts.
        </T>
      )}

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

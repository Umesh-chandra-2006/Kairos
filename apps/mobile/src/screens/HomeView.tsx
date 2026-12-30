import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { useFocusEffect, useRouter } from "expo-router";
import { checkWaiting, findLesson, type PathLesson, type SubmitTakeResult, type Waiting } from "@kairos/shared";
import { api, errorMessage, submitTake } from "../api";
import { useSession } from "../session";
import { loadUnsent, removeUnsent, seenHeldTakes, type UnsentRecording } from "../unsent";
import { BandChip, Button, Card, fonts, Pill, Row, Screen, Stat, T, Tag, useTheme } from "../ui";

function shortDate(date: string): string {
  return new Date(`${date}T12:00:00`).toDateString().slice(0, 10);
}

/** A recording the server has not answered for yet (kept on this phone), with a button to send it. */
function UnsentCard({
  userId,
  onSent,
  onArrived,
}: {
  userId: number;
  onSent: (takeId: number | null, message?: string) => void;
  /** A rep the server had already dealt with; null when only its result is not known here. */
  onArrived: (result: SubmitTakeResult | null) => void;
}) {
  const t = useTheme();
  const [waiting, setWaiting] = useState<Waiting<UnsentRecording>>({ state: "clear" });
  const arrived = useRef(onArrived);
  arrived.current = onArrived;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const check = useCallback(async () => {
    const found = await checkWaiting({
      load: () => loadUnsent(userId),
      ask: (clientKey) => api.sent(clientKey),
      forget: removeUnsent,
      onArrived: (result) => arrived.current(result),
    });
    setWaiting((before) => {
      // The rep screen heard the answer first and removed its copy.
      if (before.state === "grading" && found.state === "clear") arrived.current(null);
      return found;
    });
  }, [userId]);

  useFocusEffect(
    useCallback(() => {
      void check();
    }, [check]),
  );
  useEffect(() => {
    if (waiting.state !== "grading") return;
    const timer = setTimeout(() => void check(), 5_000);
    return () => clearTimeout(timer);
  }, [waiting, check]);

  if (waiting.state === "clear") return null;
  const recording = waiting.recording;
  if (waiting.state === "grading") {
    return (
      <Card>
        <ActivityIndicator />
        <T style={{ textAlign: "center" }}>Kairos has your last rep and is grading it.</T>
      </Card>
    );
  }

  async function send() {
    setBusy(true);
    setError(null);
    try {
      const result = await submitTake(recording.lessonId, recording.uri, recording.clientKey, recording.savedAt);
      await removeUnsent(recording.clientKey);
      await check();
      onSent(result.status === "retry" ? null : result.take.id, result.status === "retry" ? result.message : undefined);
    } catch (err) {
      // The rep screen may have finished sending it in the meantime.
      const next = await loadUnsent(userId);
      if (next?.clientKey === recording.clientKey) setError(errorMessage(err));
      else onSent(null);
      await check();
    } finally {
      setBusy(false);
    }
  }

  async function discard() {
    await removeUnsent(recording.clientKey);
    await check();
  }

  return (
    <Card style={{ borderColor: t.primary }}>
      <T variant="eyebrow">Not sent yet</T>
      <T>
        Kairos does not have your recording from {new Date(recording.savedAt).toLocaleString()} yet. It is saved on this phone.
      </T>
      {error && <T variant="error">{error}</T>}
      <Button kind="primary" label={busy ? "Sending…" : "Send it now"} busy={busy} onPress={() => void send()} />
      <Button kind="link" label="Delete it" disabled={busy} onPress={() => void discard()} />
    </Card>
  );
}

function LessonRow({ lesson, isToday, onStart }: { lesson: PathLesson; isToday: boolean; onStart: () => void }) {
  const t = useTheme();
  const locked = lesson.status === "locked";
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: t.line, paddingVertical: 12, gap: 8 }}>
      <View style={{ flexDirection: "row", gap: 10 }}>
        <T style={{ color: lesson.status === "done" ? t.success : locked ? t.muted : t.primary }}>
          {lesson.status === "done" ? "✓" : locked ? "🔒" : "●"}
        </T>
        <T variant={locked ? "muted" : "body"} strong={isToday} style={{ flex: 1 }}>
          {locked ? `Rep ${lesson.order}` : lesson.prompt}
        </T>
      </View>
      {lesson.latest && (
        <Row>
          <BandChip label="Content" band={lesson.latest.contentBand} />
          <BandChip label="Structure" band={lesson.latest.structureBand} />
          <BandChip label="Delivery" band={lesson.latest.deliveryBand} missing="not measured" />
        </Row>
      )}
      {!locked && <Button small label={lesson.status === "done" ? "Try again" : "Start"} onPress={onStart} />}
    </View>
  );
}

const DAY_SECONDS = 24 * 60 * 60;

/** Seconds until midnight on this phone, when the next rep unlocks. */
function useSecondsLeftToday(): number {
  const left = () => {
    const now = new Date();
    return DAY_SECONDS - (now.getHours() * 3600 + now.getMinutes() * 60 + now.getSeconds());
  };
  const [seconds, setSeconds] = useState(left);
  useEffect(() => {
    const timer = setInterval(() => setSeconds(left()), 1000);
    return () => clearInterval(timer);
  }, []);
  return seconds;
}

/** Counts down to midnight, when today's rep closes and the next one opens. */
function Countdown({ done }: { done: boolean }) {
  const t = useTheme();
  const seconds = useSecondsLeftToday();
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return (
    <Text style={{ fontVariant: ["tabular-nums"], fontFamily: fonts.label, fontSize: 10, lineHeight: 16, letterSpacing: 0.8, color: t.muted }}>
      {done ? "NEXT REP" : "RESETS"} {two(seconds / 3600)}:{two((seconds / 60) % 60)}:{two(seconds % 60)}
    </Text>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
}

export function HomeView() {
  const router = useRouter();
  const t = useTheme();
  const { user, path, pathError, reloadPath } = useSession();
  const [notice, setNotice] = useState<string | null>(null);
  const [arrived, setArrived] = useState<number | null>(null);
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

  // A grade on its way: look again now and then while this screen is open, so "Feedback ready" appears by itself.
  const gradeSoon = path?.heldTakes.some((h) => h.soon) ?? false;
  useFocusEffect(
    useCallback(() => {
      if (!gradeSoon) return;
      const timer = setInterval(() => void reloadPath(), 15_000);
      return () => clearInterval(timer);
    }, [gradeSoon, reloadPath]),
  );

  if (!path) {
    return (
      <Screen tab scroll={false}>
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
    <Screen tab>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <T variant="hint">{greeting()}</T>
          <T variant="heading" numberOfLines={1}>{user?.name}</T>
        </View>
        <Pill>🔥 {path.progress.streak}-day streak</Pill>
      </View>

      {user && (
        <UnsentCard
          userId={user.id}
          onSent={(takeId, message) => {
            void reloadPath();
            if (takeId !== null) openTake(takeId);
            else setNotice(message ?? null);
          }}
          onArrived={(result) => {
            void reloadPath();
            if (result?.status === "retry") setNotice(result.message);
            else if (result) setArrived(result.take.id);
          }}
        />
      )}
      {arrived !== null && (
        <Card style={{ borderColor: t.primary }}>
          <T variant="eyebrow">Your last rep arrived</T>
          <T>It was sent before the app closed, and it counts.</T>
          <Button
            kind="primary"
            label="See my feedback"
            onPress={() => {
              setArrived(null);
              openTake(arrived);
            }}
          />
        </Card>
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
        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <T variant="eyebrow">
              {path.today.repDone ? "Done for today" : path.today.courseComplete ? "Today's practice" : "Today's rep"}
            </T>
            <Countdown done={path.today.repDone} />
          </View>
          <T variant="prompt">{today.lesson.prompt}</T>
          <Row>
            <Tag label={today.unit.skill} />
            <Tag label="90 seconds" />
          </Row>
          <Button
            kind="primary"
            label={path.today.repDone ? "Try it again" : "Start today's rep →"}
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

      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stat value={path.progress.streak} label="day streak" />
        <Stat value={path.progress.xp} label="XP" />
        <Stat value={path.progress.freezesRemaining} label="freezes" />
      </View>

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

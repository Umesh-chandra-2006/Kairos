import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { AudioModule, AudioQuality, IOSOutputFormat, setAudioModeAsync, useAudioRecorder, type RecordingOptions } from "expo-audio";
import {
  canSendLater,
  findLesson,
  formatClock,
  MAX_TAKE_SECONDS,
  newClientKey,
  PREP_SECONDS,
  sendRecording,
  type SubmitTakeResult,
  type SurveyAnswer,
} from "@kairos/shared";
import { api, deleteFile, errorMessage, submitTake } from "../../src/api";
import { TakeResultCard } from "../../src/screens/TakeResultCard";
import { useSession } from "../../src/session";
import { removeUnsent, saveUnsent } from "../../src/unsent";
import { Button, Card, Row, Screen, T, useTheme } from "../../src/ui";

/** Mono 16 kHz AAC: small uploads that speech-to-text handles well. */
const RECORDING_OPTIONS: RecordingOptions = {
  extension: ".m4a",
  sampleRate: 16_000,
  numberOfChannels: 1,
  bitRate: 32_000,
  isMeteringEnabled: true,
  android: { outputFormat: "mpeg4", audioEncoder: "aac" },
  ios: { outputFormat: IOSOutputFormat.MPEG4AAC, audioQuality: AudioQuality.MEDIUM },
  web: { mimeType: "audio/webm", bitsPerSecond: 32_000 },
};

/** Background level above this (dBFS) means the room is too noisy to grade fairly. Tune on real phones. */
const NOISE_LIMIT_DB = -35;
const NOISE_CHECK_MS = 1_500;

type Phase =
  | { name: "prep" }
  | { name: "checking" }
  | { name: "noisy" }
  | { name: "recording" }
  | { name: "grading" }
  | { name: "result"; result: Exclude<SubmitTakeResult, { status: "retry" }> }
  | { name: "retry"; message: string }
  | { name: "error"; message: string; canResubmit: boolean };

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A finished recording and the id it is sent with, so sending it again never counts twice. */
interface Recording {
  uri: string;
  clientKey: string;
  finishedAt: number;
}

export default function RepScreen() {
  const router = useRouter();
  const t = useTheme();
  const params = useLocalSearchParams<{ lessonId: string }>();
  const lessonId = Number(params.lessonId);
  const { user, path, reloadPath } = useSession();
  const found = path ? findLesson(path, lessonId) : null;

  const recorder = useAudioRecorder(RECORDING_OPTIONS);
  const [phase, setPhase] = useState<Phase>({ name: "prep" });
  const [prepLeft, setPrepLeft] = useState(PREP_SECONDS);
  const [elapsed, setElapsed] = useState(0);
  const [surveyDone, setSurveyDone] = useState(false);
  const lastRecordingRef = useRef<Recording | null>(null);
  const activeRef = useRef(false);
  const mountedRef = useRef(true);

  const submit = useCallback(
    async (recording: Recording) => {
      lastRecordingRef.current = recording;
      setPhase({ name: "grading" });
      const { clientKey, finishedAt } = recording;
      let uri = recording.uri;
      const sent = await sendRecording({
        keep: async () => {
          if (!user) return false;
          const saved = await saveUnsent({ userId: user.id, lessonId, clientKey, fromUri: uri, savedAt: finishedAt });
          if (!saved) return false;
          // From here on the safe copy is the only one.
          if (saved !== uri) void deleteFile(uri);
          uri = saved;
          lastRecordingRef.current = { uri, clientKey, finishedAt };
          return true;
        },
        send: () => submitTake(lessonId, uri, clientKey),
        forget: async () => {
          await removeUnsent(clientKey);
          await deleteFile(uri);
        },
      });
      if (!sent.ok) {
        setPhase({
          name: "error",
          message: sent.kept
            ? `${errorMessage(sent.error)} Your recording is saved on this phone: send it again in a few minutes, here or from the home screen.`
            : errorMessage(sent.error),
          canResubmit: canSendLater(sent.error),
        });
        return;
      }
      lastRecordingRef.current = null;
      if (sent.result.status === "retry") {
        setPhase({ name: "retry", message: sent.result.message });
      } else {
        setSurveyDone(false);
        setPhase({ name: "result", result: sent.result });
        void reloadPath();
      }
    },
    [lessonId, reloadPath, user],
  );

  const stopAndSubmit = useCallback(async () => {
    if (!activeRef.current) return;
    activeRef.current = false;
    await recorder.stop();
    const uri = recorder.uri;
    if (!uri) {
      setPhase({ name: "error", message: "The recording could not be saved. Please try again.", canResubmit: false });
      return;
    }
    await submit({ uri, clientKey: newClientKey(), finishedAt: Date.now() });
  }, [recorder, submit]);

  const beginRecording = useCallback(async () => {
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      activeRef.current = true;
      setElapsed(0);
      setPhase({ name: "recording" });
    } catch {
      setPhase({ name: "error", message: "Recording could not start. Please try again.", canResubmit: false });
    }
  }, [recorder]);

  const beginCheck = useCallback(async () => {
    setPhase({ name: "checking" });
    try {
      const permission = await AudioModule.requestRecordingPermissionsAsync();
      if (!permission.granted) {
        setPhase({
          name: "error",
          message: "Kairos needs your microphone. Allow microphone access in your phone settings and try again.",
          canResubmit: false,
        });
        return;
      }
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });

      // Listen to the room for 1.5 seconds; this short clip is thrown away.
      await recorder.prepareToRecordAsync();
      recorder.record();
      const levels: number[] = [];
      const end = Date.now() + NOISE_CHECK_MS;
      while (Date.now() < end) {
        await wait(150);
        const level = recorder.getStatus().metering;
        if (typeof level === "number") levels.push(level);
      }
      await recorder.stop();
      // The check clip is thrown away.
      void deleteFile(recorder.uri);
      if (!mountedRef.current) return;

      const average = levels.length > 0 ? levels.reduce((a, b) => a + b, 0) / levels.length : -100;
      if (average > NOISE_LIMIT_DB) {
        setPhase({ name: "noisy" });
        return;
      }
      await beginRecording();
    } catch {
      setPhase({ name: "error", message: "Recording could not start. Please try again.", canResubmit: false });
    }
  }, [recorder, beginRecording]);

  // Prep countdown: recording starts by itself when it reaches zero.
  useEffect(() => {
    if (phase.name !== "prep") return;
    if (prepLeft <= 0) {
      void beginCheck();
      return;
    }
    const timer = setTimeout(() => setPrepLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [phase.name, prepLeft, beginCheck]);

  // Visible timer and the 90-second cap.
  useEffect(() => {
    if (phase.name !== "recording") return;
    const started = Date.now();
    const timer = setInterval(() => {
      const seconds = (Date.now() - started) / 1000;
      setElapsed(Math.min(seconds, MAX_TAKE_SECONDS));
      if (seconds >= MAX_TAKE_SECONDS) void stopAndSubmit();
    }, 200);
    return () => clearInterval(timer);
  }, [phase.name, stopAndSubmit]);

  // Stop the microphone if the user leaves mid-way.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (activeRef.current) {
        activeRef.current = false;
        void recorder.stop().catch(() => undefined);
      }
    };
  }, [recorder]);

  async function restart() {
    if (activeRef.current) {
      activeRef.current = false;
      await recorder.stop().catch(() => undefined);
      void deleteFile(recorder.uri);
    }
    lastRecordingRef.current = null;
    setPrepLeft(PREP_SECONDS);
    setPhase({ name: "prep" });
  }

  async function answerSurvey(takeId: number, answer: SurveyAnswer) {
    setSurveyDone(true);
    await api.answerSurvey(takeId, answer).catch(() => undefined);
  }

  if (!found) {
    return (
      <Screen>
        <T variant="error">This rep was not found.</T>
        <Button label="Back" onPress={() => router.back()} />
      </Screen>
    );
  }
  const { unit, lesson } = found;

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Button kind="link" label="← Back" onPress={() => router.back()} />
        <T variant="eyebrow">{unit.skill}</T>
      </View>

      <Card>
        <T variant="prompt">{lesson.prompt}</T>
        <T variant="hint">Answer in English. You have up to 90 seconds.</T>
      </Card>

      {phase.name === "prep" && (
        <Card>
          <T variant="muted">Tip: {unit.tip}</T>
          <T variant="timer">{prepLeft}</T>
          <T variant="muted" style={{ textAlign: "center" }}>
            seconds to think. Recording starts after this.
          </T>
          <Button kind="primary" label="I'm ready, start recording" onPress={() => void beginCheck()} />
        </Card>
      )}

      {phase.name === "checking" && (
        <Card style={{ alignItems: "center" }}>
          <ActivityIndicator />
          <T variant="heading">Checking for noise…</T>
          <T variant="muted">Stay quiet for a moment.</T>
        </Card>
      )}

      {phase.name === "noisy" && (
        <Card>
          <T variant="heading">It is noisy here</T>
          <T>Background noise makes grading unfair. Move somewhere quieter, or hold the phone closer.</T>
          <Button kind="primary" label="Check again" onPress={() => void beginCheck()} />
          <Button kind="link" label="Record anyway" onPress={() => void beginRecording()} />
        </Card>
      )}

      {phase.name === "recording" && (
        <Card>
          <T style={{ color: t.danger, fontWeight: "600", textAlign: "center" }}>● Recording</T>
          <T variant="timer">{formatClock(elapsed)}</T>
          <T variant="muted" style={{ textAlign: "center" }}>
            of {formatClock(MAX_TAKE_SECONDS)}. Recording stops by itself at 1:30.
          </T>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: t.line, overflow: "hidden" }}>
            <View style={{ height: 8, width: `${(elapsed / MAX_TAKE_SECONDS) * 100}%`, backgroundColor: t.primary }} />
          </View>
          <Button kind="primary" label="Stop and get my grade" onPress={() => void stopAndSubmit()} />
          <Button kind="link" label="Start over" onPress={() => void restart()} />
        </Card>
      )}

      {phase.name === "grading" && (
        <Card style={{ alignItems: "center" }}>
          <ActivityIndicator />
          <T variant="heading">Grading…</T>
          <T variant="muted">This can take a minute or two. Keep the app open.</T>
        </Card>
      )}

      {phase.name === "retry" && (
        <Card>
          <T variant="heading">Let's try that again</T>
          <T>{phase.message}</T>
          <T variant="hint">This attempt was not graded and does not count against you.</T>
          <Button kind="primary" label="Record again" onPress={() => void restart()} />
        </Card>
      )}

      {phase.name === "error" && (
        <Card>
          <T variant="error">{phase.message}</T>
          {phase.canResubmit && lastRecordingRef.current && (
            <Button kind="primary" label="Send my recording again" onPress={() => void submit(lastRecordingRef.current!)} />
          )}
          <Button label="Record again" onPress={() => void restart()} />
        </Card>
      )}

      {phase.name === "result" && (
        <>
          <TakeResultCard
            take={phase.result.take}
            footer={
              <T style={{ fontWeight: "600" }}>
                +{phase.result.xpAwarded} XP · {phase.result.progress.streak} day streak
              </T>
            }
          />

          {phase.result.askSurvey && !surveyDone && (
            <Card>
              <T>
                <T style={{ fontWeight: "700" }}>One question:</T> the grade felt fair.
              </T>
              <Row>
                <Button small label="Agree" onPress={() => void answerSurvey(phase.result.take.id, "agree")} />
                <Button small label="Not sure" onPress={() => void answerSurvey(phase.result.take.id, "neutral")} />
                <Button small label="Disagree" onPress={() => void answerSurvey(phase.result.take.id, "disagree")} />
              </Row>
            </Card>
          )}
          {phase.result.askSurvey && surveyDone && (
            <T variant="hint" style={{ textAlign: "center" }}>
              Thanks, that helps us fix the grader.
            </T>
          )}

          <Button label="Try this one again" onPress={() => void restart()} />
          <Button kind="primary" label="Done" onPress={() => router.back()} />
        </>
      )}
    </Screen>
  );
}

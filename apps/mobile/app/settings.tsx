import { useState } from "react";
import { Linking, View } from "react-native";
import { useRouter } from "expo-router";
import { GRADER_REVIEW_LABEL, PRIVACY_SUMMARY, SPEECH_CREDIT } from "@kairos/shared";
import { api, errorMessage, PRIVACY_URL } from "../src/api";
import { ensureReminderPermission } from "../src/reminders";
import { deviceTimezone, TIME_PATTERN, TIME_PRESETS } from "../src/screens/OnboardingView";
import { useSession } from "../src/session";
import { Button, Card, Check, Field, Row, Screen, T } from "../src/ui";

export default function SettingsScreen() {
  const router = useRouter();
  const { user, setUser, deleteAccount } = useSession();
  const [reminderTime, setReminderTime] = useState(user?.reminderTime ?? "19:00");
  const [saved, setSaved] = useState(false);
  const [notificationsOff, setNotificationsOff] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordMessage, setPasswordMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function changePassword() {
    if (next !== repeat) {
      setPasswordMessage({ ok: false, text: "The two new passwords are different. Type the same one twice." });
      return;
    }
    setPasswordBusy(true);
    setPasswordMessage(null);
    try {
      await api.changePassword(current, next);
      setCurrent("");
      setNext("");
      setRepeat("");
      setPasswordMessage({ ok: true, text: "Password changed. You are signed out on your other devices." });
    } catch (err) {
      setPasswordMessage({ ok: false, text: errorMessage(err) });
    } finally {
      setPasswordBusy(false);
    }
  }

  async function saveReminder() {
    setError(null);
    try {
      setNotificationsOff(!(await ensureReminderPermission()));
      setUser(await api.updateMe({ reminderTime, timezone: deviceTimezone() }));
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function setGraderReview(graderReview: boolean) {
    setBusy(true);
    setError(null);
    try {
      setUser(await api.updateMe({ graderReview }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deleteEverything() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(password);
      if (router.canDismiss()) router.dismissAll();
      router.replace("/");
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
        <Button kind="link" label="← Back" onPress={() => router.back()} />
        <T variant="eyebrow">Settings</T>
      </View>

      <Card>
        <T variant="heading">Daily reminder</T>
        <Row>
          {TIME_PRESETS.map((time) => (
            <Button
              key={time}
              small
              label={time}
              selected={reminderTime === time}
              onPress={() => {
                setReminderTime(time);
                setSaved(false);
              }}
            />
          ))}
        </Row>
        <Field
          label="Remind me at (24-hour, HH:MM)"
          value={reminderTime}
          onChangeText={(value) => {
            setReminderTime(value);
            setSaved(false);
          }}
          keyboardType="numbers-and-punctuation"
          maxLength={5}
        />
        {notificationsOff && <T variant="hint">Notifications are turned off for Kairos. Turn them on in your phone settings to get reminders.</T>}
        <Button label={saved ? "Saved" : "Save"} onPress={() => void saveReminder()} disabled={!TIME_PATTERN.test(reminderTime)} />
      </Card>

      <Card>
        <T variant="heading">Change password</T>
        <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
        <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" hint="At least 8 characters" />
        <Field label="New password again" value={repeat} onChangeText={setRepeat} secureTextEntry autoComplete="new-password" />
        {passwordMessage && <T variant={passwordMessage.ok ? "hint" : "error"}>{passwordMessage.text}</T>}
        <Button
          label="Change password"
          busy={passwordBusy}
          disabled={current.length === 0 || next.length < 8 || repeat.length === 0}
          onPress={() => void changePassword()}
        />
      </Card>

      <Card>
        <T variant="heading">Your data</T>
        {PRIVACY_SUMMARY.map((line) => (
          <T key={line} variant="hint">
            • {line}
          </T>
        ))}
        <Button kind="link" label="Full privacy notice" onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Check checked={Boolean(user?.graderReview)} disabled={busy} onChange={(on) => void setGraderReview(on)} label={GRADER_REVIEW_LABEL} />
        {!confirming ? (
          <Button kind="danger" label="Delete my account" onPress={() => setConfirming(true)} />
        ) : (
          <>
            <T>
              This permanently deletes your account, recordings, transcripts, results, streak and XP. It cannot be undone. For its
              study, Kairos keeps only an anonymous note of which days you practised, with no name, email or answers.
            </T>
            <Field label="Enter your password to confirm" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Button
              kind="danger"
              label="Delete everything"
              busy={busy}
              disabled={password.length === 0}
              onPress={() => void deleteEverything()}
            />
            <Button kind="link" label="Cancel" onPress={() => setConfirming(false)} />
          </>
        )}
      </Card>

      <Card>
        <T variant="heading">Credits</T>
        <T variant="hint">
          {SPEECH_CREDIT.text} {SPEECH_CREDIT.changes}
        </T>
        <Button kind="link" label="The model" onPress={() => void Linking.openURL(SPEECH_CREDIT.modelUrl)} />
        <Button kind="link" label="The CC BY 4.0 licence" onPress={() => void Linking.openURL(SPEECH_CREDIT.licenceUrl)} />
      </Card>

      {error && <T variant="error">{error}</T>}
    </Screen>
  );
}

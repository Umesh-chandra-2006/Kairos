import { useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import { api, errorMessage } from "../src/api";
import { ensureReminderPermission } from "../src/reminders";
import { deviceTimezone, TIME_PATTERN, TIME_PRESETS } from "../src/screens/OnboardingView";
import { useSession } from "../src/session";
import { Button, Card, Field, Row, Screen, T } from "../src/ui";

export default function SettingsScreen() {
  const router = useRouter();
  const { user, setUser, signOut } = useSession();
  const [reminderTime, setReminderTime] = useState(user?.reminderTime ?? "19:00");
  const [saved, setSaved] = useState(false);
  const [notificationsOff, setNotificationsOff] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  async function leave(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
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
        <T variant="heading">Account</T>
        <T>
          {user?.name} · {user?.email}
        </T>
        <Button label="Sign out" onPress={() => void leave(signOut)} disabled={busy} />
      </Card>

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
        <T variant="heading">Your data</T>
        <T>Recordings are private to you. Audio is deleted after 30 days; transcripts and results are kept.</T>
        {!confirming ? (
          <Button kind="danger" label="Delete my account" onPress={() => setConfirming(true)} />
        ) : (
          <>
            <T>This permanently deletes your account, recordings, results, streak and XP. It cannot be undone.</T>
            <Field label="Enter your password to confirm" value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" />
            <Button
              kind="danger"
              label="Delete everything"
              busy={busy}
              disabled={password.length === 0}
              onPress={() =>
                void leave(async () => {
                  await api.deleteAccount(password);
                  setUser(null);
                })
              }
            />
            <Button kind="link" label="Cancel" onPress={() => setConfirming(false)} />
          </>
        )}
      </Card>

      {error && <T variant="error">{error}</T>}
    </Screen>
  );
}

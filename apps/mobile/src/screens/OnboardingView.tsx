import { useState } from "react";
import { Pressable, View } from "react-native";
import type { CohortGroup } from "@kairos/shared";
import { api, errorMessage } from "../api";
import { ensureReminderPermission } from "../reminders";
import { useSession } from "../session";
import { Button, Card, Field, Row, Screen, T, useTheme } from "../ui";

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const TIME_PRESETS = ["07:30", "13:00", "19:00", "21:30"];

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
}

export function OnboardingView() {
  const { user, setUser } = useSession();
  const t = useTheme();
  const [consent, setConsent] = useState(Boolean(user?.consentAt));
  const [inviteCode, setInviteCode] = useState("");
  const [group, setGroup] = useState<CohortGroup | null>(user?.cohortGroup ?? null);
  const [reminderTime, setReminderTime] = useState(user?.reminderTime ?? "19:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCode = inviteCode.trim() !== "";
  const ready = consent && (hasCode || group !== null) && TIME_PATTERN.test(reminderTime);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await ensureReminderPermission();
      const updated = await api.updateMe({
        consent: true,
        ...(hasCode ? { inviteCode: inviteCode.trim() } : group ? { cohortGroup: group } : {}),
        reminderTime,
        timezone: deviceTimezone(),
      });
      setUser(updated);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <T variant="title">Welcome, {user?.name}</T>
      <T variant="muted">Three quick things before your first rep.</T>

      <Card>
        <T variant="heading">1. Recording</T>
        <T>
          Kairos records your spoken answer so it can be graded. Recordings are private to you. The audio is deleted after 30
          days; the transcript and your results are kept so you can see your progress. You can delete your account and all your
          data at any time in Settings.
        </T>
        <Pressable
          accessibilityRole="checkbox"
          accessibilityState={{ checked: consent }}
          onPress={() => setConsent(!consent)}
          style={{ flexDirection: "row", gap: 10, alignItems: "flex-start", minHeight: 44 }}
        >
          <View
            style={{
              width: 24,
              height: 24,
              borderRadius: 6,
              borderWidth: 2,
              borderColor: consent ? t.primary : t.muted,
              backgroundColor: consent ? t.primary : "transparent",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            {consent && <T style={{ color: t.primaryText, fontSize: 15, lineHeight: 18 }}>✓</T>}
          </View>
          <T style={{ flex: 1 }}>I agree to my answers being recorded and stored this way.</T>
        </Pressable>
      </Card>

      <Card>
        <T variant="heading">2. About you</T>
        <T>Do you have placement or job interviews in the next 3 months?</T>
        <Row>
          <View style={{ flex: 1 }}>
            <Button label="Yes" onPress={() => setGroup("A")} selected={group === "A" && !hasCode} disabled={hasCode} />
          </View>
          <View style={{ flex: 1 }}>
            <Button label="No" onPress={() => setGroup("B")} selected={group === "B" && !hasCode} disabled={hasCode} />
          </View>
        </Row>
        <Field label="Have an invite code? (optional)" value={inviteCode} onChangeText={setInviteCode} autoCapitalize="none" maxLength={64} />
      </Card>

      <Card>
        <T variant="heading">3. Daily reminder</T>
        <T>When should we remind you to do your rep?</T>
        <Row>
          {TIME_PRESETS.map((time) => (
            <Button key={time} small label={time} onPress={() => setReminderTime(time)} selected={reminderTime === time} />
          ))}
        </Row>
        <Field
          label="Or type a time (24-hour, HH:MM)"
          value={reminderTime}
          onChangeText={setReminderTime}
          keyboardType="numbers-and-punctuation"
          maxLength={5}
        />
      </Card>

      {error && <T variant="error">{error}</T>}
      <Button kind="primary" label="Start" onPress={() => void submit()} disabled={!ready} busy={busy} />
    </Screen>
  );
}

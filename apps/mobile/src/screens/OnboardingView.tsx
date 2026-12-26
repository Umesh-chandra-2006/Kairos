import { useState } from "react";
import { Linking, View } from "react-native";
import { CONSENT_VERSION, GRADER_REVIEW_LABEL, parseNames, PRIVACY_SUMMARY, type CohortGroup } from "@kairos/shared";
import { api, errorMessage, PRIVACY_URL } from "../api";
import { ensureReminderPermission } from "../reminders";
import { useSession } from "../session";
import { NamesField } from "./NamesField";
import { Button, Card, Check, Field, Row, Screen, T } from "../ui";

export const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
export const TIME_PRESETS = ["07:30", "13:00", "19:00", "21:30"];

export function deviceTimezone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Kolkata";
}

export function OnboardingView() {
  const { user, setUser } = useSession();
  const [consent, setConsent] = useState(Boolean(user?.consentAt) && (user?.consentVersion ?? 0) >= CONSENT_VERSION);
  const [names, setNames] = useState((user?.speechNames ?? []).join(", "));
  const [graderReview, setGraderReview] = useState(Boolean(user?.graderReview));
  const [inviteCode, setInviteCode] = useState("");
  const [group, setGroup] = useState<CohortGroup | null>(user?.cohortGroup ?? null);
  const [reminderTime, setReminderTime] = useState(user?.reminderTime ?? "19:00");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const hasCode = inviteCode.trim() !== "";
  // A code given at sign-up already set the group: the question is skipped.
  const groupSet = Boolean(user?.cohortGroup);
  const ready = consent && (groupSet || hasCode || group !== null) && TIME_PATTERN.test(reminderTime);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await ensureReminderPermission();
      const updated = await api.updateMe({
        consent: true,
        consentVersion: CONSENT_VERSION,
        speechNames: parseNames(names),
        graderReview,
        ...(groupSet ? {} : hasCode ? { inviteCode: inviteCode.trim() } : group ? { cohortGroup: group } : {}),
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
      <T variant="muted">
        {user?.onboarded
          ? "What happens to your recordings has changed. Please read it again before your next rep."
          : `${groupSet ? "Three" : "Four"} quick things before your first rep.`}
      </T>

      <Card>
        <T variant="heading">1. Recording and privacy</T>
        <T>Kairos records your spoken answer so it can be graded.</T>
        {PRIVACY_SUMMARY.map((line) => (
          <T key={line} variant="hint">
            • {line}
          </T>
        ))}
        <Button kind="link" label="Read the full privacy notice" onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Check checked={consent} onChange={setConsent} label="I agree to my answers being recorded, transcribed and graded this way." />
        <Check checked={graderReview} onChange={setGraderReview} label={GRADER_REVIEW_LABEL} />
      </Card>

      {!groupSet && (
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
      )}

      <Card>
        <T variant="heading">{groupSet ? "2" : "3"}. Daily reminder</T>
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

      <Card>
        <T variant="heading">{groupSet ? "3" : "4"}. Names (optional)</T>
        <T>Speech-to-text often gets names wrong. List the ones you use in answers and Kairos will listen for them.</T>
        <NamesField value={names} onChangeText={setNames} />
      </Card>

      {error && <T variant="error">{error}</T>}
      <Button kind="primary" label="Start" onPress={() => void submit()} disabled={!ready} busy={busy} />
    </Screen>
  );
}

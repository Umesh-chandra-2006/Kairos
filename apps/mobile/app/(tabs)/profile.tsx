import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { useRouter } from "expo-router";
import { parseNames } from "@kairos/shared";
import { api, errorMessage, PRIVACY_URL, TERMS_URL } from "../../src/api";
import { NamesField } from "../../src/screens/NamesField";
import { useSession } from "../../src/session";
import { TourTarget } from "../../src/Tour";
import { Button, Card, Chevron, fonts, Row, Screen, Stat, T, useAppearance, useTheme, type Appearance } from "../../src/ui";
import { useOnFocus } from "../../src/useOnFocus";

const APPEARANCES: { value: Appearance; label: string }[] = [
  { value: "system", label: "System" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
];

const loadProgress = () => api.progress();

function initials(name: string): string {
  const words = name.trim().split(/\s+/);
  return ((words[0]?.[0] ?? "") + (words.length > 1 ? (words.at(-1)?.[0] ?? "") : "")).toUpperCase();
}

function LinkRow({ title, detail, first, onPress }: { title: string; detail?: string; first?: boolean; onPress: () => void }) {
  const t = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: 52,
        paddingVertical: 10,
        borderTopWidth: first ? 0 : 1,
        borderTopColor: t.line,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <View style={{ flex: 1 }}>
        <T strong>{title}</T>
        {detail && <T variant="hint">{detail}</T>}
      </View>
      <Chevron />
    </Pressable>
  );
}

function NamesCard() {
  const { user, setUser } = useSession();
  const [names, setNames] = useState((user?.speechNames ?? []).join(", "));
  const [state, setState] = useState<"idle" | "busy" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    setState("busy");
    setError(null);
    try {
      const updated = await api.updateMe({ speechNames: parseNames(names) });
      setUser(updated);
      setNames(updated.speechNames.join(", "));
      setState("saved");
    } catch (err) {
      setError(errorMessage(err));
      setState("idle");
    }
  }

  return (
    <Card>
      <NamesField
        value={names}
        onChangeText={(text) => {
          setNames(text);
          setState("idle");
        }}
      />
      {error && <T variant="error">{error}</T>}
      <Button label={state === "saved" ? "Saved" : "Save names"} busy={state === "busy"} onPress={() => void save()} />
    </Card>
  );
}

export default function ProfileScreen() {
  const router = useRouter();
  const t = useTheme();
  const { user, path, signOut, setTouring } = useSession();
  const { appearance, setAppearance } = useAppearance();
  const { data } = useOnFocus(loadProgress);
  const [leaving, setLeaving] = useState(false);
  if (!user) return null;

  return (
    <Screen tab>
      <TourTarget tab="profile">
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          <View style={{ width: 60, height: 60, borderRadius: 16, alignItems: "center", justifyContent: "center", backgroundColor: `${t.primary}20` }}>
            <T style={{ fontFamily: fonts.displaySemi, fontSize: 22, lineHeight: 30, color: t.primary }}>{initials(user.name)}</T>
          </View>
          <View style={{ flex: 1 }}>
            <T variant="heading" numberOfLines={1}>
              {user.name}
            </T>
            <T variant="hint" numberOfLines={1}>
              {user.email}
            </T>
          </View>
        </View>
      </TourTarget>

      <View style={{ flexDirection: "row", gap: 10 }}>
        <Stat value={path?.progress.streak ?? "–"} label="streak" />
        <Stat value={path?.progress.longestStreak ?? "–"} label="longest" />
        <Stat value={data?.totalReps ?? "–"} label="reps done" />
      </View>

      <T variant="eyebrow">Preferences</T>
      <Card>
        <T strong>Appearance</T>
        <Row>
          {APPEARANCES.map(({ value, label }) => (
            <Button key={value} small label={label} selected={appearance === value} onPress={() => setAppearance(value)} />
          ))}
        </Row>
        <T variant="hint">System follows your phone&apos;s light or dark setting.</T>
      </Card>
      <NamesCard />

      <T variant="eyebrow">Account</T>
      <Card style={{ paddingVertical: 4, gap: 0 }}>
        <LinkRow first title="Settings" detail="Reminder, password, your data" onPress={() => router.push("/settings")} />
        <LinkRow title="Take the tour" detail="A short walk through the five tabs" onPress={() => setTouring(true)} />
        <LinkRow title="Privacy notice" onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <LinkRow title="Terms of service" onPress={() => void Linking.openURL(TERMS_URL)} />
      </Card>

      <Button
        kind="danger"
        label="Sign out"
        busy={leaving}
        onPress={() => {
          setLeaving(true);
          // The tab bar goes back to the sign-in screen once there is no user.
          void signOut().finally(() => setLeaving(false));
        }}
      />
    </Screen>
  );
}

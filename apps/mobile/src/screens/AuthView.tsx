import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import { ADULT_LABEL, type AppConfig } from "@kairos/shared";
import { api, errorMessage, PRIVACY_URL, serverAddressMissing, TERMS_URL } from "../api";
import { useSession } from "../session";
import { Button, Card, Check, Field, Screen, T } from "../ui";

/** Opens on sign-in; new people go on to create an account from there. */
export function AuthView({ start = "login" }: { start?: "login" | "register" }) {
  const { setUser } = useSession();
  const [mode, setMode] = useState(start);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState("");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [adult, setAdult] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.config().then(setConfig, () => undefined);
  }, []);
  const inviteOnly = config?.registrationMode === "invite";
  const code = inviteCode.trim();

  const valid =
    email.trim().includes("@") &&
    (mode === "login" ? password.length > 0 : password.length >= 8 && name.trim().length > 0 && adult && (!inviteOnly || code !== ""));

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === "register"
          ? await api.register({ name: name.trim(), email: email.trim(), password, adult: true, ...(code ? { inviteCode: code } : {}) })
          : await api.login({ email: email.trim(), password });
      setUser(result.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <View style={{ marginTop: 40, marginBottom: 8, gap: 8 }}>
        <T variant="eyebrow">{mode === "register" ? "Kairos" : "Welcome"}</T>
        <T variant="title" style={{ fontSize: 32, lineHeight: 40 }}>
          {mode === "register" ? "Create your account." : "Good to see you\nagain."}
        </T>
        <T variant="muted">
          {mode === "register" ? "Speak well, daily. One 90-second spoken answer a day." : "Your next good answer is waiting."}
        </T>
      </View>
      {serverAddressMissing && (
        <T variant="error">This copy of the app was built without the Kairos server address, so it cannot sign in. Ask for a new download link.</T>
      )}

      <Card>
        {mode === "register" && <Field label="Name" value={name} onChangeText={setName} autoComplete="name" maxLength={120} />}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
          placeholder="you@example.com"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          hint={mode === "register" ? "At least 8 characters" : undefined}
        />
        {mode === "register" && (
          <Field
            label={inviteOnly ? "Invite code" : "Invite code (optional)"}
            value={inviteCode}
            onChangeText={setInviteCode}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={64}
            hint={inviteOnly ? "Kairos is invite-only for now. Use the code from your invite message." : undefined}
          />
        )}
        {mode === "register" && (
          <Check checked={adult} onChange={setAdult} label={ADULT_LABEL} />
        )}
        {mode === "login" && (
          <Button kind="link" label="Forgot password?" onPress={() => setForgot(!forgot)} />
        )}
        {mode === "login" && forgot && (
          <T variant="hint">
            {config?.supportContact
              ? `Message ${config.supportContact} from the email you signed up with. You will get a new password to sign in with, and can change it in Settings.`
              : "Ask the person who invited you to reset it. You will get a new password to sign in with, and can change it in Settings."}
          </T>
        )}
        {error && <T variant="error">{error}</T>}
        <Button
          kind="primary"
          label={mode === "register" ? "Create account" : "Sign in →"}
          onPress={() => void submit()}
          disabled={!valid}
          busy={busy}
        />
      </Card>

      <Button
        kind="link"
        label={mode === "register" ? "Have an account? Sign in" : "New to Kairos? Create an account"}
        onPress={() => {
          setMode(mode === "register" ? "login" : "register");
          setError(null);
        }}
      />
      <View style={{ flexDirection: "row", justifyContent: "center", gap: 24 }}>
        <Button kind="link" label="Privacy notice" onPress={() => void Linking.openURL(PRIVACY_URL)} />
        <Button kind="link" label="Terms of service" onPress={() => void Linking.openURL(TERMS_URL)} />
      </View>
    </Screen>
  );
}

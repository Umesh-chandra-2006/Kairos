import { useState } from "react";
import { api, errorMessage } from "../api";
import { useSession } from "../session";
import { Button, Card, Field, Screen, T } from "../ui";

export function AuthView() {
  const { setUser } = useSession();
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const valid =
    email.trim().includes("@") && (mode === "login" ? password.length > 0 : password.length >= 8 && name.trim().length > 0);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === "register"
          ? await api.register({ name: name.trim(), email: email.trim(), password })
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
      <T variant="title" style={{ fontSize: 34, marginTop: 24 }}>
        Kairos
      </T>
      <T variant="muted">Speak well, daily. One 90-second spoken answer a day.</T>

      <Card>
        <T variant="heading">{mode === "register" ? "Create your account" : "Sign in"}</T>
        {mode === "register" && <Field label="Name" value={name} onChangeText={setName} autoComplete="name" maxLength={120} />}
        <Field
          label="Email"
          value={email}
          onChangeText={setEmail}
          autoCapitalize="none"
          autoComplete="email"
          keyboardType="email-address"
        />
        <Field
          label="Password"
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoComplete={mode === "register" ? "new-password" : "current-password"}
          hint={mode === "register" ? "At least 8 characters" : undefined}
        />
        {error && <T variant="error">{error}</T>}
        <Button
          kind="primary"
          label={mode === "register" ? "Create account" : "Sign in"}
          onPress={() => void submit()}
          disabled={!valid}
          busy={busy}
        />
      </Card>

      <Button
        kind="link"
        label={mode === "register" ? "I already have an account" : "Create a new account"}
        onPress={() => {
          setMode(mode === "register" ? "login" : "register");
          setError(null);
        }}
      />
    </Screen>
  );
}

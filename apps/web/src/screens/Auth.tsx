import { useState, type FormEvent } from "react";
import type { PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";

export function AuthScreen({ onSignedIn }: { onSignedIn: (user: PublicUser) => void }) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const result =
        mode === "register" ? await api.register({ name, email, password }) : await api.login({ email, password });
      onSignedIn(result.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <h1 className="brand">Kairos</h1>
      <p className="lead">Speak well, daily. One 90-second spoken answer a day.</p>

      <form className="card stack" onSubmit={submit}>
        <h2>{mode === "register" ? "Create your account" : "Sign in"}</h2>
        {mode === "register" && (
          <label>
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required maxLength={120} />
          </label>
        )}
        <label>
          Email
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
        </label>
        <label>
          Password
          <input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={mode === "register" ? "new-password" : "current-password"}
            minLength={mode === "register" ? 8 : 1}
            required
          />
          {mode === "register" && <span className="hint">At least 8 characters</span>}
        </label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
        </button>
      </form>

      <button className="link" onClick={() => setMode(mode === "register" ? "login" : "register")}>
        {mode === "register" ? "I already have an account" : "Create a new account"}
      </button>
    </main>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { ADULT_LABEL, type AppConfig, type PublicUser } from "@kairos/shared";
import { api, errorMessage } from "../api";

export function AuthScreen({ onSignedIn }: { onSignedIn: (user: PublicUser) => void }) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [inviteCode, setInviteCode] = useState(() => new URLSearchParams(window.location.search).get("invite") ?? "");
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [adult, setAdult] = useState(false);
  const [forgot, setForgot] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.config().then(setConfig, () => undefined);
  }, []);
  const inviteOnly = config?.registrationMode === "invite";

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const code = inviteCode.trim();
      const result =
        mode === "register"
          ? await api.register({ name, email, password, adult: true, ...(code ? { inviteCode: code } : {}) })
          : await api.login({ email, password });
      onSignedIn(result.user);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="page">
      <h1 className="logo big">
        <img src="/kairos-symbol.svg" alt="" width="44" height="44" />
        Kairos
      </h1>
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
        {mode === "register" && (
          <label>
            Invite code{inviteOnly ? "" : " (optional)"}
            <input
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
              maxLength={64}
              autoCapitalize="none"
              autoComplete="off"
              required={inviteOnly}
            />
            {inviteOnly && <span className="hint">Kairos is invite-only for now. Use the code from your invite message.</span>}
          </label>
        )}
        {mode === "register" && (
          <>
            <label className="check">
              <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} required />
              <span>{ADULT_LABEL}</span>
            </label>
            <p className="hint">
              <a href="/terms" target="_blank" rel="noreferrer">
                Read the terms of service
              </a>
            </p>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>
          {busy ? "Please wait…" : mode === "register" ? "Create account" : "Sign in"}
        </button>
      </form>

      {mode === "login" && (
        <button className="link" onClick={() => setForgot(!forgot)}>
          Forgot your password?
        </button>
      )}
      {mode === "login" && forgot && (
        <p className="hint center">
          {config?.supportContact
            ? `Message ${config.supportContact} from the email you signed up with. You will get a new password to sign in with, and can change it in Settings.`
            : "Ask the person who invited you to reset it. You will get a new password to sign in with, and can change it in Settings."}
        </p>
      )}
      <button
        className="link"
        onClick={() => {
          setMode(mode === "register" ? "login" : "register");
          setError(null);
        }}
      >
        {mode === "register" ? "I already have an account" : "Create a new account"}
      </button>
      <a className="link center" href="/privacy">
        Privacy notice
      </a>
      <a className="link center" href="/terms">
        Terms of service
      </a>
    </main>
  );
}

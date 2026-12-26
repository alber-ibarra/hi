import { useState } from "preact/hooks";
import { api, messageOf } from "../api";

export function Login(props: { onEnter: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function enter(event: SubmitEvent) {
    event.preventDefault();
    const password = new FormData(event.currentTarget as HTMLFormElement).get("password");
    setBusy(true);
    try {
      await api("POST", "/login", { password });
      props.onEnter();
    } catch (failure) {
      setError(messageOf(failure));
      setBusy(false);
    }
  }

  return (
    <main class="gate">
      <form class="gate-card" onSubmit={enter}>
        <img class="mark" src="/icon.svg" alt="" />
        <h1>Panel de Instagram</h1>
        <label for="password">Contraseña</label>
        <input id="password" name="password" type="password" autocomplete="current-password" required autofocus />
        {error && <p class="error" role="alert">{error}</p>}
        <button class="button primary" disabled={busy}>Entrar</button>
      </form>
    </main>
  );
}

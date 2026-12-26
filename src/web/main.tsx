import "@fontsource-variable/archivo/wdth.css";
import "./styles.css";
import { render } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AccountDetail, PanelState } from "../shared/types";
import { api, ApiError, messageOf, whenSignedOut } from "./api";
import { AccountView } from "./components/AccountView";
import { Login } from "./components/Login";
import { hasDrafts, type Act } from "./components/PostRow";
import { colorOf, Rail } from "./components/Rail";
import { Setup } from "./components/Setup";
import { addFiles, isUploading, subscribe, whenFinished } from "./uploads";

interface Notice {
  kind: "ok" | "error";
  text: string;
}

/** Aviso que deja el servidor al volver de Instagram; se lee una sola vez. */
function takeNotice(): Notice | null {
  const cookie = document.cookie.split("; ").find((part) => part.startsWith("aviso="));
  if (!cookie) return null;
  document.cookie = "aviso=; path=/; max-age=0; secure";
  try {
    return JSON.parse(decodeURIComponent(cookie.slice("aviso=".length)));
  } catch {
    return null;
  }
}

const inHash = () => location.hash.slice(1) || null;

function Panel({ onLeave }: { onLeave: () => void }) {
  const [state, setState] = useState<PanelState | null>(null);
  const [detail, setDetail] = useState<AccountDetail | null>(null);
  const [wanted, setWanted] = useState(inHash);
  const [notice, setNotice] = useState<Notice | null>(takeNotice);
  const [now, setNow] = useState(Date.now());
  const [, redraw] = useState(0);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    const next = await api<PanelState>("GET", "/state");
    const id = next.accounts.find((account) => account.id === inHash())?.id ?? next.accounts[0]?.id;
    const opened = id ? await api<AccountDetail>("GET", `/accounts/${id}`) : null;
    // Una respuesta lenta no debe pisar a otra más reciente.
    if (turn !== latest.current) return;
    setState(next);
    setDetail(opened);
    setNow(Date.now());
  }, []);

  const refreshQuietly = useCallback(() => {
    refresh().catch((error) => {
      if (!(error instanceof ApiError && error.status === 401)) setNotice({ kind: "error", text: messageOf(error) });
    });
  }, [refresh]);

  useEffect(() => {
    const onHash = () => setWanted(inHash());
    const onVisible = () => document.visibilityState === "visible" && refreshQuietly();
    const onExit = (event: BeforeUnloadEvent) => {
      if (isUploading() || hasDrafts()) event.preventDefault();
    };
    addEventListener("hashchange", onHash);
    addEventListener("beforeunload", onExit);
    document.addEventListener("visibilitychange", onVisible);
    whenFinished(refreshQuietly);
    const stop = subscribe(() => redraw((count) => count + 1));
    return () => {
      removeEventListener("hashchange", onHash);
      removeEventListener("beforeunload", onExit);
      document.removeEventListener("visibilitychange", onVisible);
      stop();
    };
  }, []);

  useEffect(refreshQuietly, [wanted]);

  const busy = detail?.posts.some((post) => post.status === "processing") ?? false;
  useEffect(() => {
    const timer = setInterval(refreshQuietly, busy ? 10_000 : 60_000);
    return () => clearInterval(timer);
  }, [busy]);

  useEffect(() => {
    if (notice?.kind !== "ok") return;
    const timer = setTimeout(() => setNotice(null), 5000);
    return () => clearTimeout(timer);
  }, [notice]);

  const act: Act = async (change, done) => {
    try {
      await change();
      if (done) setNotice({ kind: "ok", text: done });
      await refresh();
      return true;
    } catch (error) {
      setNotice({ kind: "error", text: messageOf(error) });
      refreshQuietly();
      return false;
    }
  };

  if (!state) return notice?.kind === "error" ? <p class="gate error" role="alert">{notice.text}</p> : null;

  const index = state.accounts.findIndex((account) => account.id === detail?.account.id);
  return (
    <div class="panel">
      {state.accounts.length > 0 && (
        <Rail accounts={state.accounts} selected={detail?.account.id ?? null} now={now} onLeave={onLeave} />
      )}
      {detail && (
        <AccountView
          key={detail.account.id}
          detail={detail}
          color={colorOf(index)}
          now={now}
          act={act}
          onFiles={(files) =>
            void addFiles(detail.account.id, files, refreshQuietly).then((problems) => {
              if (problems.length) setNotice({ kind: "error", text: `No se han añadido: ${problems.join("; ")}.` });
            })
          }
        />
      )}
      {!detail && state.missing.length > 0 && (
        <main class="gate"><Setup missing={state.missing} redirectUri={state.redirectUri} /></main>
      )}
      {!detail && !state.missing.length && (
        <main class="gate">
          <h1>Conecta tu primera cuenta</h1>
          <p>
            Inicia sesión en Instagram con la cuenta que quieras añadir y acepta los permisos. Repítelo con cada una:
            todas tendrán su propia cola de videos.
          </p>
          <a class="button primary" href="/api/instagram/connect">Conectar Instagram</a>
          <p class="hint">Tiene que ser una cuenta profesional y estar añadida como tester en tu app de Meta.</p>
        </main>
      )}
      {notice && (
        <div class={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
          {notice.text}
          <button class="link" onClick={() => setNotice(null)}>Cerrar</button>
        </div>
      )}
    </div>
  );
}

function App() {
  const [session, setSession] = useState<{ authenticated: boolean; missing: string[] } | null>(null);
  const [error, setError] = useState("");
  const load = () => api<{ authenticated: boolean; missing: string[] }>("GET", "/session").then(setSession, (e) => setError(messageOf(e)));
  useEffect(() => {
    whenSignedOut(() => setSession((current) => current && { ...current, authenticated: false }));
    void load();
  }, []);

  if (error) return <p class="gate error" role="alert">{error}</p>;
  if (!session) return null;
  const locked = session.missing.filter((name) => name === "ADMIN_PASSWORD" || name === "APP_SECRET");
  if (locked.length) return <main class="gate"><Setup missing={session.missing} /></main>;
  if (!session.authenticated) return <Login onEnter={load} />;
  return <Panel onLeave={() => void api("POST", "/logout").then(load)} />;
}

render(<App />, document.getElementById("app")!);

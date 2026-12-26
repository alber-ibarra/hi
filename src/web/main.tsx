import "@fontsource-variable/instrument-sans/wght.css";
import "./styles.css";
import { render } from "preact";
import { useCallback, useEffect, useRef, useState } from "preact/hooks";
import type { AccountDetail, PanelState } from "../shared/types";
import { api, ApiError, messageOf, whenSignedOut } from "./api";
import { AccountView } from "./components/AccountView";
import { Home } from "./components/Home";
import { Login } from "./components/Login";
import { hasDrafts, type Act } from "./components/Editor";
import { Notice, type NoticeData } from "./components/Notice";
import { Setup } from "./components/Setup";
import { Shell } from "./components/Shell";
import { restoreTheme } from "./theme";
import { Tones, tonesFor } from "./tones";
import { addFiles, isUploading, settle, subscribe, whenFinished } from "./uploads";

/** Aviso que deja el servidor al volver de Instagram; se lee una sola vez. */
function takeNotice(): NoticeData | null {
  const cookie = document.cookie.split("; ").find((part) => part.startsWith("aviso="));
  if (!cookie) return null;
  document.cookie = "aviso=; path=/; max-age=0; secure";
  try {
    return JSON.parse(decodeURIComponent(cookie.slice("aviso=".length)));
  } catch {
    return null;
  }
}

/** `#cuenta` o `#cuenta/video`; sin nada, la pantalla de inicio. */
const inHash = () => {
  const [account, post] = location.hash.slice(1).split("/");
  return { account: account || null, post: post ?? null };
};

interface View extends PanelState {
  /** La cuenta abierta o, en Inicio, `null`. */
  selected: string | null;
  /** Los videos de la cuenta abierta o, en Inicio, los de todas. */
  details: AccountDetail[];
}

function Panel({ onLeave }: { onLeave: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [wanted, setWanted] = useState(inHash);
  const [notice, setNotice] = useState<NoticeData | null>(takeNotice);
  const [now, setNow] = useState(Date.now());
  const [, redraw] = useState(0);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const turn = ++latest.current;
    const next = await api<PanelState>("GET", "/state");
    const selected = next.accounts.find((account) => account.id === inHash().account)?.id ?? null;
    const shown = next.accounts.filter((account) => !selected || account.id === selected);
    const details = await Promise.all(shown.map((account) => api<AccountDetail>("GET", `/accounts/${account.id}`)));
    // Una respuesta lenta no debe pisar a otra más reciente.
    if (turn !== latest.current) return;
    setView({ ...next, selected, details });
    settle(details.flatMap((detail) => detail.posts));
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

  useEffect(refreshQuietly, [wanted.account]);

  const busy = view?.details.some((detail) => detail.posts.some((post) => post.status === "processing")) ?? false;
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

  const upload = (accountId: string, files: File[]) =>
    void addFiles(accountId, files, refreshQuietly).then((problems) => {
      if (problems.length) setNotice({ kind: "error", text: `No se han añadido: ${problems.join("; ")}.` });
    });

  if (!view) return notice?.kind === "error" ? <p class="gate error" role="alert">{notice.text}</p> : null;

  const { accounts, details, missing } = view;
  const opened = view.selected ? details[0]! : null;
  return (
    <Tones.Provider value={tonesFor(accounts)}>
      {accounts.length > 0 && (
        <Shell accounts={accounts} selected={opened?.account ?? null} onLeave={onLeave}>
          {opened ? (
            <AccountView
              key={opened.account.id}
              detail={opened}
              open={wanted.post}
              now={now}
              act={act}
              onFiles={(files) => upload(opened.account.id, files)}
            />
          ) : (
            <Home details={details} now={now} onFiles={upload} />
          )}
        </Shell>
      )}
      {!accounts.length && missing.length > 0 && (
        <main class="gate"><Setup missing={missing} redirectUri={view.redirectUri} /></main>
      )}
      {!accounts.length && !missing.length && (
        <main class="gate">
          <section class="gate-card">
            <img class="mark" src="/icon.svg" alt="" />
            <h1>Conecta tu primera cuenta</h1>
            <p>
              Inicia sesión en Instagram con la cuenta que quieras añadir y acepta los permisos. Repítelo con cada una:
              todas tendrán su propia cola de videos.
            </p>
            <a class="button primary" href="/api/instagram/connect">Conectar Instagram</a>
            <p class="hint">Tiene que ser una cuenta profesional y estar añadida como tester en tu app de Meta.</p>
          </section>
        </main>
      )}
      {notice && <Notice notice={notice} onClose={() => setNotice(null)} />}
    </Tones.Provider>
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

restoreTheme();
render(<App />, document.getElementById("app")!);

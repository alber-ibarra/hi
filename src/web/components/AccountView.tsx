import { CircleAlert, Clock, Ellipsis, ExternalLink, Pause, Play, Upload } from "lucide-preact";
import { useRef, useState } from "preact/hooks";
import type { Account, AccountDetail, Post } from "../../shared/types";
import { api } from "../api";
import { describeSchedule, untilLabel, whenLabel } from "../format";
import { arrange, followsTimetable, moved, needsText, type GroupKind } from "../queue";
import { toneStyle } from "../tones";
import { Card, Cover, FreeTurn } from "./Card";
import { Confirm } from "./Dialog";
import { Editor, type Act } from "./Editor";
import { ScheduleDialog } from "./ScheduleDialog";

const TITLES: Record<GroupKind, string> = {
  failed: "No se han publicado",
  processing: "Publicándose",
  bare: "Falta el texto",
  uploading: "Subiendo",
  waiting: "En espera",
};

/** Hasta cuándo hay videos: lo que de verdad se quiere saber de una cola. */
function runway(account: Account, posts: Post[], now: number): string {
  if (account.status === "disconnected") return "Nada saldrá hasta que la conectes otra vez.";
  if (account.paused) return "En pausa. No sale nada hasta que la reanudes.";
  const times = posts.filter((post) => post.status === "queued").map((post) => post.expectedAt ?? 0);
  const last = Math.max(0, ...times);
  if (last) return `Tienes videos hasta ${untilLabel(last, now)}.`;
  if (times.length) return account.schedule ? "Escribe el texto de los videos para que entren en el calendario." : "Elige un horario para que los videos salgan solos.";
  return "No hay videos en cola.";
}

function Published({ posts, now }: { posts: Post[]; now: number }) {
  return (
    <section class="published">
      <h2>Publicados</h2>
      <ul>
        {posts.map((post) => (
          <li key={post.id}>
            <span class="mini"><Cover post={post} /></span>
            <span class="published-text">
              <span>{post.caption || post.filename}</span>
              <small>{whenLabel(post.publishedAt!, now)}</small>
            </span>
            {post.permalink && (
              <a class="icon-button" href={post.permalink} target="_blank" rel="noreferrer" aria-label="Ver en Instagram" title="Ver en Instagram">
                <ExternalLink />
              </a>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AccountView(props: {
  detail: AccountDetail;
  index: number;
  now: number;
  act: Act;
  onFiles: (files: File[]) => void;
}) {
  const { detail: { account, posts, slots }, act, now } = props;
  const [openId, setOpenId] = useState<string | null>(null);
  const [window_, setWindow] = useState<"schedule" | "remove" | null>(null);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const path = `/accounts/${account.id}`;
  const { groups, week, later } = arrange(posts, slots, now);
  const published = posts.filter((post) => post.status === "published");
  const order = posts.filter(followsTimetable).map((post) => post.id);
  const timetable = describeSchedule(account.schedule);
  const opened = posts.find((post) => post.id === openId && post.status !== "published");
  const place = opened ? order.indexOf(opened.id) : -1;
  const nextBare = posts.find((post) => post.id !== openId && needsText(post));
  const disconnected = account.status === "disconnected";
  const hasWeek = week.some((day) => day.items.length > 0);
  const empty = posts.every((post) => post.status === "published");
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

  const pick = () => picker.current?.click();
  const move = (id: string, target: string) => void act(() => api("PUT", `${path}/order`, { ids: moved(posts, id, target) }));
  const card = (post: Post, dated = false) => (
    <Card key={post.id} post={post} now={now} dated={dated} onOpen={() => setOpenId(post.id)} onMove={move} />
  );

  return (
    <main
      class="account"
      style={toneStyle(props.index)}
      onDragOver={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropping(false);
      }}
      onDrop={(event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setDropping(false);
        props.onFiles([...event.dataTransfer!.files]);
      }}
    >
      <div class="heading">
        <div>
          <h1>{account.username}</h1>
          <p>{runway(account, posts, now)}</p>
        </div>
        <div class="buttons">
          <button class="button timetable" onClick={() => setWindow("schedule")} aria-label={timetable ? `Cambiar horario. ${timetable}` : "Elegir horario"}>
            <Clock />
            <span>{timetable ?? "Elegir horario"}</span>
          </button>
          <button
            class="button"
            onClick={() =>
              act(() => api("PATCH", path, { paused: !account.paused }), account.paused ? "Cuenta reanudada." : "Cuenta en pausa.")
            }
          >
            {account.paused ? <Play /> : <Pause />}
            {account.paused ? "Reanudar" : "Pausar"}
          </button>
          <button class="button primary" onClick={pick}><Upload />Subir videos</button>
          <details class="menu">
            <summary class="icon-button" aria-label="Más opciones"><Ellipsis /></summary>
            <button
              onClick={(event) => {
                event.currentTarget.closest("details")!.open = false;
                setWindow("remove");
              }}
            >
              Quitar del panel
            </button>
          </details>
          <input
            ref={picker}
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov,.m4v"
            multiple
            hidden
            aria-label={`Subir videos a @${account.username}`}
            onChange={(event) => {
              props.onFiles([...(event.currentTarget.files ?? [])]);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </div>

      {disconnected && (
        <div class="callout alert">
          <CircleAlert />
          <span>Instagram ha retirado el permiso de esta cuenta. Tus videos siguen aquí.</span>
          <a class="button" href="/api/instagram/connect">Volver a conectar</a>
        </div>
      )}

      {groups.length > 0 && (
        <div class="tray">
          {groups.map((group) => (
            <section key={group.kind} class={group.kind}>
              <h2>{TITLES[group.kind]}</h2>
              <div class="cards">{group.posts.map((post) => card(post))}</div>
            </section>
          ))}
        </div>
      )}

      {hasWeek && (
        <div class="week">
          {week.map((day, index) => (
            <section key={day.date.getTime()} class={`day${index === 0 ? " today" : ""}${day.items.length ? "" : " blank"}`}>
              <h2>
                {day.label}
                <small>{day.date.toLocaleDateString("es", { day: "numeric", month: "short" })}</small>
              </h2>
              {day.items.map(({ time, post }) => (post ? card(post) : <FreeTurn key={time} time={time} onPick={pick} />))}
            </section>
          ))}
        </div>
      )}

      {later.length > 0 && (
        <div class="tray">
          <section>
            <h2>Más adelante</h2>
            <div class="cards">{later.map((post) => card(post, true))}</div>
          </section>
        </div>
      )}

      {empty && !hasWeek && (
        <div class="start">
          <button onClick={pick}>
            <Upload />
            <strong>Sube los videos de @{account.username}</strong>
            <span>Arrástralos aquí o elígelos. MP4 o MOV, hasta 300 MB y 15 minutos cada uno.</span>
          </button>
          {!timetable && (
            <button onClick={() => setWindow("schedule")}>
              <Clock />
              <strong>Elige a qué horas publica</strong>
              <span>Saldrá un video en cada turno, en el orden que tú quieras.</span>
            </button>
          )}
        </div>
      )}

      {published.length > 0 && <Published posts={published} now={now} />}

      {dropping && <div class="drop">Suelta los videos para @{account.username}</div>}
      {opened && (
        <Editor
          key={opened.id}
          post={opened}
          account={account}
          act={act}
          now={now}
          previous={order[place - 1] ?? null}
          following={place < 0 ? null : (order[place + 1] ?? null)}
          onMove={move}
          onNext={needsText(opened) && nextBare ? () => setOpenId(nextBare.id) : null}
          onClose={() => setOpenId((current) => (current === opened.id ? null : current))}
        />
      )}
      {window_ === "schedule" && (
        <ScheduleDialog
          account={account}
          onSave={(schedule) => act(() => api("PATCH", path, { schedule }), "Horario guardado.")}
          onClose={() => setWindow(null)}
        />
      )}
      {window_ === "remove" && (
        <Confirm
          title={`¿Quitar @${account.username}?`}
          text="Se borrarán del panel sus videos en cola y su historial. Lo que ya está en Instagram no cambia."
          action="Quitar cuenta"
          danger
          onConfirm={() => act(() => api("DELETE", path), `@${account.username} ya no está en el panel.`)}
          onClose={() => setWindow(null)}
        />
      )}
    </main>
  );
}

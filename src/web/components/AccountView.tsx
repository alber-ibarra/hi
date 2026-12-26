import { CircleAlert, CircleCheck, Clock, Ellipsis, Pause, Pencil, Play, Upload } from "lucide-preact";
import { useContext, useRef, useState } from "preact/hooks";
import type { Account, AccountDetail, Post } from "../../shared/types";
import { api } from "../api";
import { describeSchedule, untilLabel } from "../format";
import { arrange, followsTimetable, moved, needsText, type GroupKind } from "../queue";
import { Tones } from "../tones";
import { Avatar } from "./Avatar";
import { FreeTurn, PostButton } from "./Card";
import { Confirm } from "./Dialog";
import { Editor, type Act } from "./Editor";
import { EmptyFrame, PublishedItem } from "./Item";
import { Menu } from "./Menu";
import { ScheduleDialog } from "./ScheduleDialog";

const TITLES: Record<GroupKind, string> = {
  failed: "No se han publicado",
  processing: "Publicándose",
  bare: "Falta el texto",
  uploading: "Subiendo",
  waiting: "En espera",
};
const PUBLISHED_SHOWN = 6;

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

export function AccountView(props: {
  detail: AccountDetail;
  /** Video que hay que abrir al entrar, si se llega desde Inicio. */
  open: string | null;
  now: number;
  act: Act;
  onFiles: (files: File[]) => void;
}) {
  const { detail: { account, posts, slots }, act, now } = props;
  const [openId, setOpenId] = useState(props.open);
  const [window_, setWindow] = useState<"schedule" | "remove" | null>(null);
  const [allPublished, setAllPublished] = useState(false);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const path = `/accounts/${account.id}`;
  const tone = useContext(Tones)[account.id];
  const { groups, week, later } = arrange(posts, slots, now);
  const published = posts.filter((post) => post.status === "published");
  const order = posts.filter(followsTimetable).map((post) => post.id);
  const timetable = describeSchedule(account.schedule);
  const opened = posts.find((post) => post.id === openId && post.status !== "published");
  const place = opened ? order.indexOf(opened.id) : -1;
  const nextBare = posts.find((post) => post.id !== openId && needsText(post));
  const disconnected = account.status === "disconnected";
  const hasWeek = week.some((day) => day.items.length > 0);
  const empty = published.length === posts.length;
  const programmed = posts.filter((post) => post.status === "queued" && post.expectedAt !== null).length;
  const bare = posts.filter(needsText).length;
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

  const pick = () => picker.current?.click();
  const move = (id: string, target: string) => void act(() => api("PUT", `${path}/order`, { ids: moved(posts, id, target) }));
  const show = (post: Post, look: "card" | "item") => (
    <PostButton key={post.id} post={post} now={now} look={look} onOpen={() => setOpenId(post.id)} onMove={move} />
  );
  function close(id: string) {
    setOpenId((current) => (current === id ? null : current));
    // Que al recargar no se vuelva a abrir el mismo video.
    if (location.hash.includes("/")) history.replaceState(null, "", `#${account.id}`);
  }

  return (
    <main
      class="content"
      style={{ "--tone": tone }}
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
        <Avatar account={account} size="large" />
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
          <Menu class="button square" label="Más opciones" button={<Ellipsis />}>
            <button type="button" class="alert" onClick={() => setWindow("remove")}>Quitar del panel</button>
          </Menu>
          <button class="button primary" onClick={pick}><Upload />Subir videos</button>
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
          <a class="button primary" href="/api/instagram/connect">Volver a conectar</a>
        </div>
      )}

      {groups.map((group) => (
        <section key={group.kind} class={`panel ${group.kind}`}>
          <h2>{TITLES[group.kind]}<span class="count">{group.posts.length}</span></h2>
          <div class="items grid">{group.posts.map((post) => show(post, "item"))}</div>
        </section>
      ))}

      {hasWeek && (
        <section class="calendar">
          <div class="calendar-bar">
            <h2>Próximos 7 días</h2>
            <ul class="tally">
              <li><Clock /><strong>{programmed}</strong> {programmed === 1 ? "programado" : "programados"}</li>
              {bare > 0 && <li class="warn"><Pencil /><strong>{bare}</strong> sin texto</li>}
              {account.failed > 0 && <li class="alert"><CircleAlert /><strong>{account.failed}</strong> con error</li>}
              {published.length > 0 && <li class="good"><CircleCheck /><strong>{published.length}</strong> {published.length === 1 ? "publicado" : "publicados"}</li>}
            </ul>
          </div>
          <div class="week">
            {week.map((day, index) => (
              <section key={day.date.getTime()} class={`day${index === 0 ? " today" : ""}${day.items.length ? "" : " blank"}`}>
                <h3>
                  {day.label}
                  <small>{day.date.toLocaleDateString("es", { day: "numeric", month: "short" })}</small>
                </h3>
                {day.items.map(({ time, post }) => (post ? show(post, "card") : <FreeTurn key={time} time={time} onPick={pick} />))}
              </section>
            ))}
          </div>
        </section>
      )}

      {later.length > 0 && (
        <section class="panel">
          <h2>Más adelante<span class="count">{later.length}</span></h2>
          <div class="items grid">{later.map((post) => show(post, "item"))}</div>
        </section>
      )}

      {empty && !hasWeek && (
        <div class="empty">
          <EmptyFrame tone={tone} />
          <h2>Sube los videos de {account.username}</h2>
          <p>Arrástralos aquí o elígelos. MP4 o MOV, hasta 300 MB y 15 minutos cada uno.</p>
          <div class="buttons">
            <button class="button primary" onClick={pick}>Elegir videos</button>
            {!timetable && <button class="button" onClick={() => setWindow("schedule")}>Elegir a qué horas publica</button>}
          </div>
        </div>
      )}

      {published.length > 0 && (
        <section class="panel">
          <h2>
            Publicados<span class="count">{published.length}</span>
            {published.length > PUBLISHED_SHOWN && (
              <button type="button" class="button small" aria-expanded={allPublished} onClick={() => setAllPublished(!allPublished)}>
                {allPublished ? "Ver menos" : "Ver todos"}
              </button>
            )}
          </h2>
          <ul class="items grid">
            {published.slice(0, allPublished ? undefined : PUBLISHED_SHOWN).map((post) => (
              <PublishedItem key={post.id} post={post} now={now} lead={<span class="chip good"><CircleCheck />Publicado</span>} />
            ))}
          </ul>
        </section>
      )}

      {dropping && <div class="drop">Suelta los videos para {account.username}</div>}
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
          onClose={() => close(opened.id)}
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
          title={`¿Quitar ${account.username}?`}
          text="Se borrarán del panel sus videos en cola y su historial. Lo que ya está en Instagram no cambia."
          action="Quitar cuenta"
          danger
          onConfirm={() => act(() => api("DELETE", path), `${account.username} ya no está en el panel.`)}
          onClose={() => setWindow(null)}
        />
      )}
    </main>
  );
}

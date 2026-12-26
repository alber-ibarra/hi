import { useRef, useState } from "preact/hooks";
import type { Account, AccountDetail, Post } from "../../shared/types";
import { api } from "../api";
import { describeSchedule, whenLabel } from "../format";
import { followsTimetable, groupQueue, moved, type Group } from "../queue";
import { Confirm } from "./Dialog";
import { PostRow, type Act } from "./PostRow";
import { ScheduleDialog } from "./ScheduleDialog";

function hintFor(group: Group, account: Account): string | null {
  if (group.kind === "bare") return "Sin texto no entran en el horario.";
  if (group.kind !== "waiting") return null;
  if (account.status === "disconnected") return "Saldrán cuando vuelvas a conectar la cuenta.";
  if (account.paused) return "Saldrán cuando reanudes la cuenta.";
  return "Elige un horario para que salgan solos.";
}

function Published({ posts, now }: { posts: Post[]; now: number }) {
  return (
    <section class="group">
      <h2>Publicados</h2>
      <ul class="published">
        {posts.map((post) => (
          <li key={post.id}>
            <span class="published-when">{whenLabel(post.publishedAt!, now)}</span>
            <span class="published-text">{post.caption || post.filename}</span>
            {post.permalink && <a href={post.permalink} target="_blank" rel="noreferrer">Ver en Instagram</a>}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function AccountView(props: {
  detail: AccountDetail;
  color: string;
  now: number;
  act: Act;
  onFiles: (files: File[]) => void;
}) {
  const { detail: { account, posts }, act } = props;
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [dropping, setDropping] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const path = `/accounts/${account.id}`;
  const groups = groupQueue(posts, props.now);
  const published = posts.filter((post) => post.status === "published");
  const order = posts.filter(followsTimetable).map((post) => post.id);
  const timetable = describeSchedule(account.schedule);
  const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

  return (
    <main
      class="account"
      style={{ "--account": props.color }}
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
      <header class="band">
        <div>
          <h1>{account.username}</h1>
          <p>
            {account.status === "disconnected"
              ? "Instagram ha retirado el permiso. Nada saldrá en esta cuenta hasta que la conectes otra vez."
              : account.paused
                ? `En pausa. ${timetable ?? "Sin horario"}.`
                : (timetable ?? "Sin horario: los videos no salen solos todavía.")}
          </p>
        </div>
        <div class="buttons">
          {account.status === "disconnected" && <a class="button solid" href="/api/instagram/connect">Volver a conectar</a>}
          <button class={account.status === "disconnected" ? "button" : "button solid"} onClick={() => picker.current?.click()}>
            Subir videos
          </button>
          <button class="button" onClick={() => setEditing(true)}>{timetable ? "Cambiar horario" : "Elegir horario"}</button>
          <button
            class="button"
            onClick={() =>
              act(() => api("PATCH", path, { paused: !account.paused }), account.paused ? "Cuenta reanudada." : "Cuenta en pausa.")
            }
          >
            {account.paused ? "Reanudar" : "Pausar"}
          </button>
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
      </header>

      {!groups.length && (
        <button class="invite" onClick={() => picker.current?.click()}>
          <strong>Arrastra aquí los videos de @{account.username}</strong>
          <span>o elígelos de tu dispositivo. MP4 o MOV, hasta 300 MB y 15 minutos cada uno.</span>
        </button>
      )}
      {groups.map((group) => {
        const hint = hintFor(group, account);
        return (
          <section class={`group ${group.kind}`} key={group.title}>
            <h2>{group.title}{hint && <small>{hint}</small>}</h2>
            <ul>
              {group.posts.map((post) => {
                const place = order.indexOf(post.id);
                return (
                  <PostRow
                    key={post.id}
                    post={post}
                    username={account.username}
                    act={act}
                    previous={order[place - 1] ?? null}
                    following={place < 0 ? null : (order[place + 1] ?? null)}
                    onMove={(id, target) => act(() => api("PUT", `${path}/order`, { ids: moved(posts, id, target) }))}
                  />
                );
              })}
            </ul>
          </section>
        );
      })}
      {published.length > 0 && <Published posts={published} now={props.now} />}
      <footer>
        <button class="link" onClick={() => setRemoving(true)}>Quitar @{account.username} del panel</button>
      </footer>

      {dropping && <div class="drop">Suelta los videos para @{account.username}</div>}
      {editing && (
        <ScheduleDialog
          account={account}
          onSave={(schedule) => act(() => api("PATCH", path, { schedule }), "Horario guardado.")}
          onClose={() => setEditing(false)}
        />
      )}
      {removing && (
        <Confirm
          title={`¿Quitar @${account.username}?`}
          text="Se borrarán del panel sus videos en cola y su historial. Lo que ya está en Instagram no cambia."
          action="Quitar cuenta"
          danger
          onConfirm={() => act(() => api("DELETE", path), `@${account.username} ya no está en el panel.`)}
          onClose={() => setRemoving(false)}
        />
      )}
    </main>
  );
}

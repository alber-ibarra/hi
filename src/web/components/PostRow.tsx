import { useState } from "preact/hooks";
import { MAX_CAPTION, type Post } from "../../shared/types";
import { api } from "../api";
import { followsTimetable } from "../queue";
import { timeLabel, toLocalInput } from "../format";
import { forget, resume, uploadOf } from "../uploads";
import { Confirm, Dialog } from "./Dialog";

/** Textos escritos y sin guardar; sobreviven al cambiar de cuenta. */
const drafts = new Map<string, string>();
export const hasDrafts = () => drafts.size > 0;

/** Ejecuta un cambio, refresca la pantalla y avisa si algo falla. */
export type Act = (change: () => Promise<unknown>, done?: string) => Promise<boolean>;

const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;

function Thumb({ post }: { post: Post }) {
  const [open, setOpen] = useState(false);
  const [broken, setBroken] = useState(false);
  const source = uploadOf(post.id)?.preview ?? (post.hasFile ? `/api/posts/${post.id}/video` : null);
  if (!source) return <span class="thumb empty" />;
  return (
    <>
      <button class="thumb" onClick={() => setOpen(true)} aria-label={`Ver ${post.filename}`}>
        {broken ? (
          <span class="thumb-text">Sin vista previa</span>
        ) : (
          <video src={`${source}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} onError={() => setBroken(true)} />
        )}
      </button>
      {open && (
        <Dialog title={post.filename} onClose={() => setOpen(false)}>
          <video class="player" src={source} controls autoplay playsInline />
        </Dialog>
      )}
    </>
  );
}

function UploadState({ post, act }: { post: Post; act: Act }) {
  const upload = uploadOf(post.id);
  const remove = () => {
    forget(post.id);
    void act(() => api("DELETE", `/posts/${post.id}`));
  };
  if (!upload) {
    return (
      <p class="error">
        La subida se interrumpió. Bórralo y súbelo otra vez. <button class="link" onClick={remove}>Borrar</button>
      </p>
    );
  }
  if (upload.error) {
    return (
      <p class="error" role="alert">
        {upload.error} <button class="link" onClick={() => resume(post.id)}>Seguir subiendo</button>{" "}
        <button class="link" onClick={remove}>Borrar</button>
      </p>
    );
  }
  const percent = Math.min(99, Math.floor((upload.sent / post.size) * 100));
  return (
    <p class="progress">
      <progress max={100} value={percent} aria-label={`Subiendo ${post.filename}`} />
      {percent} % de {megabytes(post.size)} <button class="link" onClick={remove}>Cancelar</button>
    </p>
  );
}

export function PostRow(props: {
  post: Post;
  username: string;
  act: Act;
  previous: string | null;
  following: string | null;
  onMove: (id: string, target: string) => void;
}) {
  const { post, act } = props;
  const [draft, setDraft] = useState<string | null>(drafts.get(post.id) ?? null);
  const [asking, setAsking] = useState<"publish" | "delete" | null>(null);
  const [dating, setDating] = useState(false);
  const [over, setOver] = useState(false);
  const text = draft ?? post.caption;
  const path = `/posts/${post.id}`;
  const editable = post.status !== "processing";
  const movable = followsTimetable(post);
  const waiting = post.status === "queued" || post.status === "failed";

  const write = (value: string) => {
    const next = value === post.caption ? null : value;
    if (next === null) drafts.delete(post.id);
    else drafts.set(post.id, next);
    setDraft(next);
  };
  const saveText = () =>
    act(async () => {
      await api("PATCH", path, { caption: text });
      drafts.delete(post.id);
    }, "Texto guardado.").then((saved) => saved && setDraft(null));
  const remove = () =>
    act(async () => {
      await api("DELETE", path);
      drafts.delete(post.id);
      forget(post.id);
    }, "Video borrado.");

  function saveDate(event: SubmitEvent) {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget as HTMLFormElement).get("date"));
    void act(() => api("PATCH", path, { scheduledAt: new Date(value).getTime() }), "Fecha guardada.").then(
      (saved) => saved && setDating(false),
    );
  }

  return (
    <li
      class={over ? "post over" : "post"}
      onDragOver={(event) => {
        if (!movable || !event.dataTransfer?.types.includes("text/x-post")) return;
        event.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event) => {
        setOver(false);
        const id = event.dataTransfer?.getData("text/x-post");
        if (!movable || !id) return;
        event.preventDefault();
        if (id !== post.id) props.onMove(id, post.id);
      }}
    >
      {post.status === "queued" && post.expectedAt !== null && (
        <div
          class={movable ? "when movable" : "when"}
          draggable={movable}
          title={movable ? "Arrastra para cambiar el orden" : undefined}
          onDragStart={(event) => event.dataTransfer?.setData("text/x-post", post.id)}
        >
          <time dateTime={new Date(post.expectedAt).toISOString()}>{timeLabel(post.expectedAt)}</time>
          {post.scheduledAt !== null && <span>fecha fija</span>}
        </div>
      )}
      <Thumb post={post} />
      <div class="post-main">
        {post.error && <p class="error">{post.error}</p>}
        {post.status === "uploading" && <UploadState post={post} act={act} />}
        <textarea
          aria-label={`Texto de ${post.filename}`}
          placeholder={post.noCaption ? "Saldrá sin texto" : "Escribe el texto del video"}
          rows={2}
          maxLength={MAX_CAPTION}
          readOnly={!editable}
          value={text}
          onInput={(event) => write(event.currentTarget.value)}
        />
        {draft !== null && (
          <div class="buttons">
            <button class="button primary" onClick={saveText}>Guardar texto</button>
            <button class="button" onClick={() => write(post.caption)}>Descartar</button>
            <span class="hint">{text.length} de {MAX_CAPTION}</span>
          </div>
        )}
        {dating && (
          <form class="buttons" onSubmit={saveDate}>
            <input
              type="datetime-local"
              name="date"
              aria-label="Fecha y hora"
              required
              min={toLocalInput(Date.now())}
              defaultValue={toLocalInput(post.scheduledAt ?? post.expectedAt ?? Date.now() + 3_600_000)}
            />
            <button class="button primary">Guardar fecha</button>
            <button type="button" class="button" onClick={() => setDating(false)}>Cancelar</button>
          </form>
        )}
        <div class="actions">
          <span class="filename">{post.filename}</span>
          {waiting && draft === null && (
            <button class="link strong" onClick={() => setAsking("publish")}>
              {post.status === "failed" ? "Reintentar" : "Publicar ahora"}
            </button>
          )}
          {waiting && !dating && (
            <button class="link" onClick={() => setDating(true)}>{post.scheduledAt ? "Cambiar fecha" : "Poner fecha"}</button>
          )}
          {(post.scheduledAt !== null || post.status === "failed") && waiting && (
            <button class="link" onClick={() => act(() => api("PATCH", path, { scheduledAt: null }), "Vuelve a la cola.")}>
              Volver a la cola
            </button>
          )}
          {post.status === "queued" && !post.caption && draft === null && (
            <button class="link" onClick={() => act(() => api("PATCH", path, { noCaption: !post.noCaption }))}>
              {post.noCaption ? "Necesita texto" : "Dejar sin texto"}
            </button>
          )}
          {movable && props.previous && (
            <button class="link" onClick={() => props.onMove(post.id, props.previous!)}>Subir un puesto</button>
          )}
          {movable && props.following && (
            <button class="link" onClick={() => props.onMove(post.id, props.following!)}>Bajar un puesto</button>
          )}
          {waiting && <button class="link" onClick={() => setAsking("delete")}>Borrar</button>}
        </div>
      </div>
      {asking === "publish" && (
        <Confirm
          title={`¿Publicar en @${props.username}?`}
          text="El video saldrá en Instagram en uno o dos minutos. Desde el panel no se puede deshacer."
          action="Publicar ahora"
          onConfirm={() => act(() => api("POST", `${path}/publish`), `Publicándose en @${props.username}.`)}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "delete" && (
        <Confirm
          title="¿Borrar este video?"
          text={`${post.filename} se borrará del panel y no se publicará.`}
          action="Borrar video"
          danger
          onConfirm={remove}
          onClose={() => setAsking(null)}
        />
      )}
    </li>
  );
}

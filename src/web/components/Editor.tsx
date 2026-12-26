import { ChevronDown, ChevronUp, CircleAlert, Send, Trash2, Volume2, VolumeX } from "lucide-preact";
import { useState } from "preact/hooks";
import { MAX_CAPTION, type Account, type Post } from "../../shared/types";
import { api } from "../api";
import { toLocalInput, whenLabel } from "../format";
import { followsTimetable } from "../queue";
import { forget, resume, uploadOf } from "../uploads";
import { Confirm, Dialog } from "./Dialog";
import { sourceOf } from "./Item";

/** Textos escritos y sin guardar; sobreviven al cerrar el editor. */
const drafts = new Map<string, string>();
export const hasDrafts = () => drafts.size > 0;
export const draftOf = (id: string) => drafts.get(id);

/** Ejecuta un cambio, refresca la pantalla y avisa si algo falla. */
export type Act = (change: () => Promise<unknown>, done?: string) => Promise<boolean>;

/** Cómo quedará en Instagram: el video con el nombre y el texto encima. */
function Preview({ post, username, text }: { post: Post; username: string; text: string }) {
  const [muted, setMuted] = useState(true);
  const [broken, setBroken] = useState(false);
  const source = sourceOf(post);
  return (
    <div class="preview">
      {source && !broken ? (
        <video src={source} autoplay loop muted={muted} playsInline onError={() => setBroken(true)} />
      ) : (
        <span class="cover-blank" />
      )}
      <span class="shade" />
      {broken && <p class="preview-note">Este navegador no puede mostrar el video. No afecta a la publicación.</p>}
      {source && !broken && (
        <button
          type="button"
          class="button square on-video"
          aria-label={muted ? "Activar sonido" : "Quitar sonido"}
          onClick={() => setMuted(!muted)}
        >
          {muted ? <VolumeX /> : <Volume2 />}
        </button>
      )}
      <div class="preview-text">
        <strong>{username}</strong>
        <p>{text}</p>
      </div>
    </div>
  );
}

function UploadLine({ post }: { post: Post }) {
  const upload = uploadOf(post.id);
  if (post.status !== "uploading") return null;
  if (!upload) return <p class="callout alert"><CircleAlert />La subida se interrumpió. Borra este video y súbelo otra vez.</p>;
  if (upload.error) {
    return (
      <p class="callout alert">
        <CircleAlert />
        <span>{upload.error}</span>
        <button type="button" class="button" onClick={() => resume(post.id)}>Seguir subiendo</button>
      </p>
    );
  }
  return (
    <div class="uploading">
      <progress max={1} value={upload.sent / post.size} aria-label="Subiendo" />
      <span>Subiendo. Puedes ir escribiendo el texto.</span>
    </div>
  );
}

export function Editor(props: {
  post: Post;
  account: Account;
  act: Act;
  now: number;
  previous: string | null;
  following: string | null;
  onMove: (id: string, target: string) => void;
  /** Abre el siguiente video al que le falta el texto, si lo hay. */
  onNext: (() => void) | null;
  onClose: () => void;
}) {
  const { post, account, act } = props;
  const path = `/posts/${post.id}`;
  const [text, setText] = useState(drafts.get(post.id) ?? post.caption);
  const [silent, setSilent] = useState(post.noCaption);
  const [fixed, setFixed] = useState(post.scheduledAt !== null);
  const [date, setDate] = useState(() => toLocalInput(post.scheduledAt ?? post.expectedAt ?? Date.now() + 3_600_000));
  const [asking, setAsking] = useState<"publish" | "delete" | null>(null);

  const failed = post.status === "failed";
  const locked = post.status === "processing";
  const written = text.trim();

  function write(value: string) {
    // Al momento, para que cerrar justo después no pierda lo escrito.
    if (value === post.caption) drafts.delete(post.id);
    else drafts.set(post.id, value);
    setText(value);
  }

  function changes() {
    const patch: { caption?: string; noCaption?: boolean; scheduledAt?: number | null } = {};
    if (written !== post.caption) patch.caption = written;
    if (silent !== post.noCaption) patch.noCaption = silent;
    const when = fixed ? new Date(date).getTime() : null;
    // Guardar un video con error lo devuelve a la cola, aunque no cambie nada.
    if (failed || when !== (post.scheduledAt && new Date(toLocalInput(post.scheduledAt)).getTime())) patch.scheduledAt = when;
    return patch;
  }
  const pending = Object.keys(changes()).length > 0;

  async function save(event: SubmitEvent) {
    event.preventDefault();
    const saved = await act(async () => {
      await api("PATCH", path, changes());
      drafts.delete(post.id);
    }, "Guardado.");
    if (!saved) return;
    if (props.onNext) props.onNext();
    else props.onClose();
  }

  async function publish() {
    const { caption } = changes();
    const started = await act(async () => {
      if (caption !== undefined) await api("PATCH", path, { caption });
      drafts.delete(post.id);
      await api("POST", `${path}/publish`);
    }, `Publicándose en @${account.username}.`);
    if (started) props.onClose();
  }

  async function remove() {
    const removed = await act(async () => {
      await api("DELETE", path);
      drafts.delete(post.id);
    }, "Video borrado.");
    if (!removed) return;
    forget(post.id);
    props.onClose();
  }

  return (
    <Dialog title={post.filename} wide onClose={props.onClose}>
      <form class="editor" onSubmit={save}>
        <Preview post={post} username={account.username} text={text} />
        <div class="editor-fields">
          {post.error && <p class="callout alert"><CircleAlert />{post.error}</p>}
          {locked && <p class="callout">Instagram está procesando el video. Suele tardar uno o dos minutos.</p>}
          <UploadLine post={post} />

          <div class="field">
            <label for="caption">Texto</label>
            <textarea
              id="caption"
              rows={6}
              maxLength={MAX_CAPTION}
              readOnly={locked}
              autofocus={matchMedia("(pointer: fine)").matches}
              value={text}
              onInput={(event) => write(event.currentTarget.value)}
            />
            <span class="counter">{text.length} de {MAX_CAPTION}</span>
          </div>

          {!locked && (
            <fieldset class="field when">
              <legend>Cuándo sale</legend>
              <label class="choice">
                <input type="radio" name="when" checked={!fixed} onChange={() => setFixed(false)} />
                <span>
                  <strong>Por horario</strong>
                  <small>
                    {!account.schedule
                      ? "Esta cuenta aún no tiene horario"
                      : followsTimetable(post) && post.expectedAt
                        ? whenLabel(post.expectedAt, props.now)
                        : "En el próximo turno libre"}
                  </small>
                </span>
                {!fixed && followsTimetable(post) && (
                  <span class="order">
                    <button type="button" class="button square" aria-label="Adelantar un puesto" disabled={!props.previous} onClick={() => props.onMove(post.id, props.previous!)}>
                      <ChevronUp />
                    </button>
                    <button type="button" class="button square" aria-label="Retrasar un puesto" disabled={!props.following} onClick={() => props.onMove(post.id, props.following!)}>
                      <ChevronDown />
                    </button>
                  </span>
                )}
              </label>
              <label class="choice">
                <input type="radio" name="when" checked={fixed} onChange={() => setFixed(true)} />
                <span>
                  <strong>En una fecha fija</strong>
                  {!fixed && <small>El día y la hora que tú digas</small>}
                </span>
                {fixed && (
                  <input
                    type="datetime-local"
                    aria-label="Fecha y hora"
                    required
                    value={date}
                    onInput={(event) => setDate(event.currentTarget.value)}
                  />
                )}
              </label>
              {!written && !fixed && (
                <label class="check">
                  <input type="checkbox" checked={silent} onChange={() => setSilent(!silent)} />
                  Dejar que salga sin texto
                </label>
              )}
            </fieldset>
          )}

          {!locked && (
            <div class="editor-foot">
              <button type="button" class="button square" aria-label="Borrar video" title="Borrar video" onClick={() => setAsking("delete")}>
                <Trash2 />
              </button>
              {post.hasFile && (
                <button type="button" class="button" onClick={() => setAsking("publish")}>
                  <Send />
                  {failed ? "Reintentar ahora" : "Publicar ahora"}
                </button>
              )}
              <button class="button primary" disabled={!pending}>
                {failed ? "Devolver a la cola" : props.onNext ? "Guardar y seguir" : "Guardar"}
              </button>
            </div>
          )}
        </div>
      </form>
      {asking === "publish" && (
        <Confirm
          title={`¿Publicar en @${account.username}?`}
          text={`${written ? "" : "Saldrá sin texto. "}El video aparecerá en Instagram en uno o dos minutos. Desde el panel no se puede deshacer.`}
          action="Publicar"
          onConfirm={publish}
          onClose={() => setAsking(null)}
        />
      )}
      {asking === "delete" && (
        <Confirm
          title="¿Borrar este video?"
          text={`${post.filename} se borrará del panel y no se publicará.`}
          action="Borrar"
          danger
          onConfirm={remove}
          onClose={() => setAsking(null)}
        />
      )}
    </Dialog>
  );
}

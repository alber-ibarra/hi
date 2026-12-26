import { CircleAlert, LoaderCircle, Pencil, Pin, Plus } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Post } from "../../shared/types";
import { timeLabel, whenLabel } from "../format";
import { followsTimetable, needsText } from "../queue";
import { uploadOf } from "../uploads";
import { draftOf } from "./Editor";

export const sourceOf = (post: Post) =>
  uploadOf(post.id)?.preview ?? (post.hasFile ? `/api/posts/${post.id}/video` : null);

/** Fotograma del video, o el tono de la cuenta si no se puede mostrar. */
export function Cover({ post }: { post: Post }) {
  const [broken, setBroken] = useState(false);
  const source = sourceOf(post);
  if (!source || broken) return <span class="cover-blank" />;
  return <video src={`${source}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} onError={() => setBroken(true)} />;
}

function Badge({ post }: { post: Post }) {
  const upload = uploadOf(post.id);
  if (post.status === "failed" || upload?.error || (post.status === "uploading" && !upload)) {
    return <span class="badge alert"><CircleAlert />{post.status === "failed" ? "No ha salido" : "Subida parada"}</span>;
  }
  if (post.status === "processing") return <span class="badge"><LoaderCircle class="spin" />Publicándose</span>;
  if (upload) return <span class="badge">{Math.min(99, Math.floor((upload.sent / post.size) * 100))} %</span>;
  if (draftOf(post.id) !== undefined) return <span class="badge"><Pencil />Sin guardar</span>;
  if (needsText(post)) return <span class="badge"><Pencil />Escribir texto</span>;
  return null;
}

export function Card(props: {
  post: Post;
  now: number;
  /** Muestra también el día, fuera del calendario. */
  dated?: boolean;
  onOpen: () => void;
  onMove: (id: string, target: string) => void;
}) {
  const { post } = props;
  const [over, setOver] = useState(false);
  const movable = followsTimetable(post);
  const upload = uploadOf(post.id);
  const time = post.status === "queued" && post.expectedAt !== null ? post.expectedAt : null;
  return (
    <button
      type="button"
      class={over ? "card over" : "card"}
      aria-label={`Abrir ${post.filename}`}
      draggable={movable}
      onClick={props.onOpen}
      onDragStart={(event) => event.dataTransfer?.setData("text/x-post", post.id)}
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
      <Cover post={post} />
      <span class="shade" />
      {time !== null && (
        <time dateTime={new Date(time).toISOString()}>
          {props.dated ? whenLabel(time, props.now) : timeLabel(time)}
          {post.scheduledAt !== null && <Pin aria-label="fecha fija" />}
        </time>
      )}
      <span class="card-foot">
        <Badge post={post} />
        <span class="card-text">{post.caption || (post.noCaption ? "Sin texto" : post.filename)}</span>
      </span>
      {upload && <span class="upload-bar" style={{ scale: `${upload.sent / post.size} 1` }} />}
    </button>
  );
}

export function FreeTurn({ time, onPick }: { time: number; onPick: () => void }) {
  return (
    <button type="button" class="free" onClick={onPick} aria-label={`Turno libre a las ${timeLabel(time)}. Subir videos`}>
      <span>{timeLabel(time)}</span>
      <Plus />
    </button>
  );
}

import { CircleAlert, Clock, LoaderCircle, Pin, Plus } from "lucide-preact";
import { useState } from "preact/hooks";
import type { Post } from "../../shared/types";
import { timeLabel, whenLabel } from "../format";
import { followsTimetable, needsText } from "../queue";
import { uploadOf } from "../uploads";
import { draftOf } from "./Editor";
import { Cover, Item, textOf } from "./Item";

/** El estado del video, si hay algo que contar. */
function Chip({ post }: { post: Post }) {
  const upload = uploadOf(post.id);
  if (post.status === "failed") return <span class="chip alert"><CircleAlert />No ha salido</span>;
  if (upload?.error || (post.status === "uploading" && !upload)) return <span class="chip alert"><CircleAlert />Subida parada</span>;
  if (post.status === "processing") return <span class="chip quiet"><LoaderCircle class="spin" />Publicándose</span>;
  if (upload) return <span class="chip quiet">{Math.min(99, Math.floor((upload.sent / post.size) * 100))} %</span>;
  if (draftOf(post.id) !== undefined) return <span class="chip warn">Sin guardar</span>;
  if (needsText(post)) return <span class="chip warn">Escribir texto</span>;
  return null;
}

/** Un video que abre su editor: tarjeta en el calendario, fila en las listas. Se arrastra para cambiar el orden. */
export function PostButton(props: {
  post: Post;
  now: number;
  look: "card" | "item";
  onOpen: () => void;
  onMove: (id: string, target: string) => void;
}) {
  const { post, look } = props;
  const [over, setOver] = useState(false);
  const movable = followsTimetable(post);
  const upload = uploadOf(post.id);
  const time = post.status === "queued" ? post.expectedAt : null;
  const Icon = post.scheduledAt !== null ? Pin : Clock;
  const when = time !== null && (
    <time dateTime={new Date(time).toISOString()}>
      <Icon aria-label={post.scheduledAt !== null ? "Fecha fija" : undefined} />
      {look === "card" ? timeLabel(time) : whenLabel(time, props.now)}
    </time>
  );
  return (
    <button
      type="button"
      class={`post ${look}${over ? " over" : ""}${post.status === "failed" ? " failed" : ""}`}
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
      {look === "card" ? (
        <>
          <span class="thumb"><Cover post={post} /></span>
          <span class="item-body">
            <span class="item-top">{when}<Chip post={post} /></span>
            <span class="item-text">{textOf(post)}</span>
          </span>
        </>
      ) : (
        <Item post={post} lead={when || post.filename} side={<Chip post={post} />} text={post.error ?? (when ? textOf(post) : post.caption || " ")} />
      )}
      {upload && <span class="upload-bar" style={{ scale: `${upload.sent / post.size} 1` }} />}
    </button>
  );
}

export function FreeTurn({ time, onPick }: { time: number; onPick: () => void }) {
  return (
    <button type="button" class="free" onClick={onPick} aria-label={`Turno libre a las ${timeLabel(time)}. Subir videos`}>
      {timeLabel(time)}
      <Plus />
    </button>
  );
}

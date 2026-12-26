import { ExternalLink, Upload } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import type { Post } from "../../shared/types";
import { whenLabel } from "../format";
import { uploadOf } from "../uploads";

export const sourceOf = (post: Post) =>
  uploadOf(post.id)?.preview ?? (post.hasFile ? `/api/posts/${post.id}/video` : null);

/** Fotograma del video, o el color de la cuenta si no se puede mostrar. */
export function Cover({ post }: { post: Post }) {
  const [broken, setBroken] = useState(false);
  const source = sourceOf(post);
  if (!source || broken) return <span class="cover-blank" />;
  return <video src={`${source}#t=0.5`} preload="metadata" muted playsInline tabIndex={-1} onError={() => setBroken(true)} />;
}

/** El hueco del primer video de una cuenta. */
export function EmptyFrame({ tone }: { tone: string | undefined }) {
  return (
    <span class="frame empty" style={{ "--tone": tone }} aria-hidden="true">
      <span class="cover-blank"><Upload /></span>
    </span>
  );
}

export const textOf = (post: Post) => post.caption || (post.noCaption ? "Sin texto" : post.filename);

/** Contenido de una fila: portada, una línea de datos y el texto. */
export function Item(props: { post: Post; lead: ComponentChildren; side?: ComponentChildren; text?: ComponentChildren }) {
  return (
    <>
      <span class="thumb"><Cover post={props.post} /></span>
      <span class="item-body">
        <span class="item-top">
          <span class="item-lead">{props.lead}</span>
          {props.side}
        </span>
        <span class="item-text">{props.text ?? textOf(props.post)}</span>
      </span>
    </>
  );
}

export function PublishedItem({ post, now, lead, tone }: { post: Post; now: number; lead: ComponentChildren; tone?: string | undefined }) {
  return (
    <li class="item" style={tone && { "--tone": tone }}>
      <Item
        post={post}
        lead={lead}
        side={
          <>
            <time dateTime={new Date(post.publishedAt!).toISOString()}>{whenLabel(post.publishedAt!, now)}</time>
            {post.permalink && (
              <a class="button small" href={post.permalink} target="_blank" rel="noreferrer" aria-label="Ver en Instagram">
                Ver<ExternalLink />
              </a>
            )}
          </>
        }
      />
    </li>
  );
}

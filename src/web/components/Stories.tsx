import { LogOut, Plus } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";
import type { Account } from "../../shared/types";
import { whenLabel } from "../format";
import { toneOf, toneStyle } from "../tones";

const RADIUS = 33;
const LENGTH = 2 * Math.PI * RADIUS;
/** A partir de aquí los trozos serían demasiado pequeños para contarlos. */
const MAX_SEGMENTS = 16;

/** El anillo de las historias, con un trozo por cada video en cola. */
export function Ring({ id, count, index }: { id: string; count: number; index: number }) {
  const { from, to } = toneOf(index);
  const segments = Math.min(count, MAX_SEGMENTS);
  const gap = segments > 1 ? 6.5 : 0;
  const dash = segments ? `${LENGTH / segments - gap} ${gap}` : undefined;
  return (
    <svg class="ring" viewBox="0 0 72 72" aria-hidden="true">
      <linearGradient id={`tone-${id}`} x1="0" y1="1" x2="1" y2="0">
        <stop offset="0" stop-color={from} />
        <stop offset="1" stop-color={to} />
      </linearGradient>
      <circle
        cx="36" cy="36" r={RADIUS} fill="none" stroke-width="4" stroke-linecap={segments > 1 ? "round" : undefined}
        stroke={segments ? `url(#tone-${id})` : "var(--line)"}
        stroke-dasharray={dash}
        transform="rotate(-86 36 36)"
      />
    </svg>
  );
}

function Avatar({ account }: { account: Account }) {
  return (
    <span class="avatar" aria-hidden="true">
      {account.username.charAt(0).toUpperCase()}
      {account.picture && (
        <img src={account.picture} alt="" referrerpolicy="no-referrer" onError={(event) => event.currentTarget.remove()} />
      )}
    </span>
  );
}

function statusOf(account: Account, now: number): { text: string; alert?: boolean } {
  if (account.status === "disconnected") return { text: "Reconectar", alert: true };
  if (account.failed) return { text: account.failed === 1 ? "1 con error" : `${account.failed} con error`, alert: true };
  if (account.paused) return { text: "En pausa" };
  if (account.nextAt) return { text: whenLabel(account.nextAt, now) };
  if (account.queued) return { text: "Por preparar" };
  return { text: "Sin videos" };
}

export function Stories(props: { accounts: Account[]; selected: string | null; now: number; onLeave: () => void }) {
  const list = useRef<HTMLUListElement>(null);
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [props.selected]);
  return (
    <header class="top">
      <nav aria-label="Cuentas">
        <ul class="stories" ref={list}>
          {props.accounts.map((account, index) => {
            const status = statusOf(account, props.now);
            return (
              <li key={account.id}>
                <a
                  href={`#${account.id}`}
                  class="story"
                  style={toneStyle(index)}
                  aria-current={account.id === props.selected ? "page" : undefined}
                >
                  <span class="story-face">
                    <Ring id={account.id} count={account.queued} index={index} />
                    <Avatar account={account} />
                    {status.alert && <span class="story-alert" aria-hidden="true">!</span>}
                  </span>
                  <span class="story-name">{account.username}</span>
                  <span class={status.alert ? "story-status alert" : "story-status"}>{status.text}</span>
                  <span class="hidden">{account.queued} en cola</span>
                </a>
              </li>
            );
          })}
          <li>
            <a href="/api/instagram/connect" class="story add" aria-label="Conectar Instagram">
              <span class="story-face"><Plus /></span>
              <span class="story-name">Conectar</span>
            </a>
          </li>
        </ul>
      </nav>
      <button class="icon-button" aria-label="Salir" title="Salir" onClick={props.onLeave}><LogOut /></button>
    </header>
  );
}

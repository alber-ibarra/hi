import type { Account } from "../../shared/types";
import { whenLabel } from "../format";

/** Un color por cuenta, para saber siempre en cuál se está publicando. */
const COLORS = ["#2743d1", "#0a7350", "#7b2cbf", "#8f5600", "#b3196b", "#00687a"];
export const colorOf = (index: number) => COLORS[index % COLORS.length]!;

export function Avatar({ account }: { account: Account }) {
  return (
    <span class="avatar" aria-hidden="true">
      {account.username.charAt(0).toUpperCase()}
      {account.picture && <img src={account.picture} alt="" referrerpolicy="no-referrer" onError={(event) => event.currentTarget.remove()} />}
    </span>
  );
}

function statusOf(account: Account, now: number): { text: string; alert?: boolean } {
  if (account.status === "disconnected") return { text: "Hay que reconectarla", alert: true };
  if (account.failed) return { text: account.failed === 1 ? "1 video con error" : `${account.failed} videos con error`, alert: true };
  if (account.paused) return { text: "En pausa" };
  if (account.nextAt) return { text: whenLabel(account.nextAt, now) };
  return { text: account.schedule ? "Nada programado" : "Sin horario" };
}

export function Rail(props: { accounts: Account[]; selected: string | null; now: number; onLeave: () => void }) {
  return (
    <nav class="rail" aria-label="Cuentas">
      <ul>
        {props.accounts.map((account, index) => {
          const status = statusOf(account, props.now);
          return (
            <li key={account.id}>
              <a
                href={`#${account.id}`}
                class="tile"
                style={{ "--account": colorOf(index) }}
                aria-current={account.id === props.selected ? "page" : undefined}
              >
                <Avatar account={account} />
                <span class="tile-text">
                  <span class="tile-name">{account.username}</span>
                  <span class={status.alert ? "tile-status alert" : "tile-status"}>{status.text}</span>
                </span>
                <span class="tile-count" title="Videos en cola">
                  {account.queued}
                  <span class="hidden"> en cola</span>
                </span>
              </a>
            </li>
          );
        })}
      </ul>
      <div class="rail-foot">
        <a class="button" href="/api/instagram/connect">Conectar Instagram</a>
        <button class="link" onClick={props.onLeave}>Salir</button>
      </div>
    </nav>
  );
}

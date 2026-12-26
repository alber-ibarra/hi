import { CalendarClock, ChevronDown, Clapperboard, Plus, Send, Upload, UsersRound } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useContext, useRef } from "preact/hooks";
import type { AccountDetail } from "../../shared/types";
import { dayLabel, timeLabel, whenLabel } from "../format";
import { greeting, headline, statusOf, summarize } from "../overview";
import { Tones } from "../tones";
import { Avatar } from "./Avatar";
import { Cover, EmptyFrame, Item, PublishedItem } from "./Item";
import { Menu } from "./Menu";

const SHOWN = 6;

function Stat(props: { icon: ComponentChildren; title: string; children: ComponentChildren }) {
  return (
    <section class="stat">
      <h2><span class="tile">{props.icon}</span>{props.title}</h2>
      {props.children}
    </section>
  );
}

/** La cuenta con sus próximos tres videos en abanico; el primero en salir, delante. */
function AccountCard({ detail: { account, posts }, now }: { detail: AccountDetail; now: number }) {
  const status = statusOf(account, now);
  const tone = useContext(Tones)[account.id];
  const next = posts
    .filter((post) => post.status !== "published" && post.status !== "failed")
    .sort((a, b) => (a.expectedAt ?? Infinity) - (b.expectedAt ?? Infinity) || 0)
    .slice(0, 3);
  return (
    <a class="account-card" href={`#${account.id}`}>
      <span class={`fan fan-${next.length}`} style={{ "--tone": tone }}>
        {next.map((post) => <span key={post.id} class="frame"><Cover post={post} /></span>)}
        {!next.length && <EmptyFrame tone={tone} />}
      </span>
      <span class="account-card-name"><Avatar account={account} /><strong>{account.username}</strong></span>
      <span class="account-card-foot">
        <span class={`chip ${status.tone}`}>{status.text}</span>
        <span>{account.queued ? `${account.queued} en cola` : ""}</span>
      </span>
    </a>
  );
}

export function Home(props: { details: AccountDetail[]; now: number; onFiles: (accountId: string, files: File[]) => void }) {
  const { details, now } = props;
  const tones = useContext(Tones);
  const summary = summarize(details, now);
  const next = summary.upcoming[0];
  const picker = useRef<HTMLInputElement>(null);
  const target = useRef("");
  const lost = summary.disconnected.length;

  return (
    <main class="content">
      <div class="heading">
        <div>
          <h1>{greeting(now)}</h1>
          <p>{headline(summary)}</p>
        </div>
        <div class="buttons">
          <a class="button" href="/api/instagram/connect"><Plus />Conectar cuenta</a>
          <Menu class="button primary" button={<><Upload />Subir videos<ChevronDown /></>}>
            <p>¿A qué cuenta?</p>
            {details.map(({ account }) => (
              <button
                key={account.id}
                type="button"
                onClick={() => {
                  target.current = account.id;
                  picker.current?.click();
                }}
              >
                <Avatar account={account} />{account.username}
              </button>
            ))}
          </Menu>
          <input
            ref={picker}
            type="file"
            accept="video/mp4,video/quicktime,.mp4,.mov,.m4v"
            multiple
            hidden
            aria-label="Elegir videos"
            onChange={(event) => {
              props.onFiles(target.current, [...(event.currentTarget.files ?? [])]);
              event.currentTarget.value = "";
            }}
          />
        </div>
      </div>

      <div class="stats">
        <Stat icon={<CalendarClock />} title="Lo próximo">
          {next ? (
            <a class="stat-next" href={`#${next.account.id}/${next.post.id}`}>
              <strong>{whenLabel(next.post.expectedAt!, now)}</strong>
              <span>{next.account.username}<Avatar account={next.account} /></span>
            </a>
          ) : (
            <p class="stat-next"><strong>Nada previsto</strong><span>Sube videos y ponles horario</span></p>
          )}
        </Stat>
        <Stat icon={<Clapperboard />} title="En cola">
          <p><strong class="figure">{summary.queued}</strong>{summary.bare ? <span class="warn">{summary.bare} sin texto</span> : summary.queued ? "Todos con su texto" : "Sube los siguientes"}</p>
        </Stat>
        <Stat icon={<Send />} title="Publicados">
          <p><strong class="figure">{summary.published}</strong>En los últimos 7 días</p>
        </Stat>
        <Stat icon={<UsersRound />} title="Cuentas">
          <p><strong class="figure">{details.length}</strong>{lost ? <span class="alert">{lost} por reconectar</span> : <span class="good">{details.length === 1 ? "Conectada" : "Todas conectadas"}</span>}</p>
        </Stat>
      </div>

      <div class="account-cards">
        {details.map((detail) => <AccountCard key={detail.account.id} detail={detail} now={now} />)}
      </div>

      <div class="columns">
        <section class="panel">
          <h2>Publicados</h2>
          <p class="hint">Lo último que ha salido, en cualquier cuenta</p>
          {summary.recent.length ? (
            <ul class="items">
              {summary.recent.slice(0, SHOWN).map(({ post, account }) => (
                <PublishedItem key={post.id} post={post} now={now} tone={tones[account.id]} lead={<><Avatar account={account} />{account.username}</>} />
              ))}
            </ul>
          ) : (
            <p class="nothing">Aquí verás cada Reel cuando se publique.</p>
          )}
        </section>
        <section class="panel">
          <h2>Próximos</h2>
          <p class="hint">{summary.upcoming.length ? `${summary.upcoming.length} con hora prevista` : "Ningún video tiene hora todavía"}</p>
          {summary.upcoming.length ? (
            <ol class="items timeline">
              {summary.upcoming.slice(0, SHOWN).map(({ post, account }) => (
                <li key={post.id}>
                  <time dateTime={new Date(post.expectedAt!).toISOString()}>{timeLabel(post.expectedAt!)}</time>
                  <a class="item" href={`#${account.id}/${post.id}`}>
                    <Item
                      post={post}
                      lead={<><Avatar account={account} />{account.username}</>}
                      side={<span class="item-day">{dayLabel(post.expectedAt!, now)}</span>}
                    />
                  </a>
                </li>
              ))}
            </ol>
          ) : (
            <p class="nothing">Salen por orden cuando tienen texto y su cuenta tiene horario.</p>
          )}
        </section>
      </div>
    </main>
  );
}

import { House, LogOut, Moon, Plus, Sun } from "lucide-preact";
import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";
import type { Account } from "../../shared/types";
import { chooseTheme, currentTheme, onDeviceTheme, type Theme } from "../theme";
import { Avatar } from "./Avatar";

function Controls({ theme, onTheme, onLeave }: { theme: Theme; onTheme: (theme: Theme) => void; onLeave: () => void }) {
  return (
    <div class="controls">
      <button type="button" class="button leave" onClick={onLeave}><LogOut />Salir</button>
      <button type="button" class="button square" aria-label="Modo claro" aria-pressed={theme === "light"} onClick={() => onTheme("light")}><Sun /></button>
      <button type="button" class="button square" aria-label="Modo oscuro" aria-pressed={theme === "dark"} onClick={() => onTheme("dark")}><Moon /></button>
    </div>
  );
}

/** Menú lateral en pantallas anchas; en el móvil, la barra flotante de abajo. */
export function Shell(props: { accounts: Account[]; selected: Account | null; onLeave: () => void; children: ComponentChildren }) {
  const list = useRef<HTMLUListElement>(null);
  const [theme, setTheme] = useState(currentTheme);
  useEffect(() => onDeviceTheme(() => setTheme(currentTheme())), []);
  const controls = (
    <Controls
      theme={theme}
      onTheme={(next) => {
        chooseTheme(next);
        setTheme(next);
      }}
      onLeave={props.onLeave}
    />
  );
  useEffect(() => {
    list.current?.querySelector("[aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    scrollTo(0, 0);
  }, [props.selected?.id]);
  return (
    <div class="shell">
      <aside class="side">
        <p class="brand"><img src="/icon.svg" alt="" />Panel de Instagram</p>
        <nav aria-label="Cuentas">
          <ul ref={list}>
            <li>
              <a class="tab" href="#" aria-current={props.selected ? undefined : "page"}>
                <span class="tab-icon"><House /></span>
                <span class="tab-name">Inicio</span>
              </a>
            </li>
            <li class="side-title" aria-hidden="true">Cuentas</li>
            {props.accounts.map((account) => {
              const alert = account.status === "disconnected" || account.failed > 0;
              return (
                <li key={account.id}>
                  <a class="tab account-tab" href={`#${account.id}`} aria-current={props.selected?.id === account.id ? "page" : undefined}>
                    <span class="tab-icon"><Avatar account={account} /></span>
                    <span class="tab-name">{account.username}</span>
                    {alert ? (
                      <span class="tab-alert"><span class="hidden">Necesita atención</span></span>
                    ) : (
                      account.queued > 0 && <span class="tab-count">{account.queued}<span class="hidden"> en cola</span></span>
                    )}
                  </a>
                </li>
              );
            })}
            <li>
              <a class="tab" href="/api/instagram/connect">
                <span class="tab-icon"><Plus /></span>
                <span class="tab-name">Conectar cuenta</span>
              </a>
            </li>
          </ul>
        </nav>
        {controls}
      </aside>
      <div class="page">
        <header class="bar">
          <p class="brand"><img src="/icon.svg" alt="" />Panel de Instagram</p>
          <p class="crumbs">
            <a href="#"><House />Inicio</a>
            {props.selected && <span>{props.selected.username}</span>}
          </p>
          {controls}
        </header>
        {props.children}
      </div>
    </div>
  );
}

import type { ComponentChildren } from "preact";
import { useId, useRef } from "preact/hooks";

/** Un botón que despliega opciones. Se cierra al elegir, con Escape o al pulsar fuera. */
export function Menu(props: { class: string; label?: string; button: ComponentChildren; children: ComponentChildren }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  function place(event: ToggleEvent) {
    if (event.newState !== "open") return;
    const { bottom, right } = button.current!.getBoundingClientRect();
    list.current!.style.top = `${bottom + 6}px`;
    list.current!.style.right = `${document.documentElement.clientWidth - right}px`;
  }
  return (
    <>
      <button ref={button} type="button" class={props.class} aria-label={props.label} title={props.label} popovertarget={id}>
        {props.button}
      </button>
      <div ref={list} id={id} popover="auto" class="menu" onBeforeToggle={place} onClick={() => list.current?.hidePopover()}>
        {props.children}
      </div>
    </>
  );
}

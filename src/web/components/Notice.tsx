import { CircleAlert, CircleCheck, X } from "lucide-preact";
import { useEffect, useRef } from "preact/hooks";

export interface NoticeData {
  kind: "ok" | "error";
  text: string;
}

/** Como `popover`, se ve también por encima de una ventana abierta. */
export function Notice({ notice, onClose }: { notice: NoticeData; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.hidePopover();
    ref.current?.showPopover();
  }, [notice]);
  return (
    <div ref={ref} popover="manual" class={`notice ${notice.kind}`} role={notice.kind === "error" ? "alert" : "status"}>
      {notice.kind === "error" ? <CircleAlert /> : <CircleCheck />}
      <span>{notice.text}</span>
      <button class="button square" aria-label="Cerrar aviso" onClick={onClose}><X /></button>
    </div>
  );
}

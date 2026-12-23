import { useEffect, useId, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import "./local.css";

export function EditorDialog({
  title,
  close,
  children,
  footer,
  busy = false,
  wide = false,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  wide?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    // Never the close button. On touch a field would raise the keyboard over the dialog.
    const field = matchMedia("(hover:none)").matches ? null : node.querySelector<HTMLElement>(
      ".le-dialog-body :is(select,textarea,input:not([type=checkbox],[type=radio],[type=file],[type=color],[type=range])):not(:disabled,[readonly])"
    );
    (field ?? node.querySelector<HTMLElement>("footer .le-play:not(:disabled)") ?? node.querySelector("h2")!).focus();
    return () => node.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      className={"le-dialog" + (wide ? " le-wide" : "")}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) close();
      }}
    >
      <header>
        <h2 id={heading} tabIndex={-1}>{title}</h2>
        <button className="le-icon" disabled={busy} onClick={close} aria-label="Закрыть">
          <X />
        </button>
      </header>
      <div className="le-dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

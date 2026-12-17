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
        <h2 id={heading}>{title}</h2>
        <button className="le-icon" disabled={busy} onClick={close} aria-label="Закрыть">
          <X />
        </button>
      </header>
      <div className="le-dialog-body">{children}</div>
      {footer && <footer>{footer}</footer>}
    </dialog>
  );
}

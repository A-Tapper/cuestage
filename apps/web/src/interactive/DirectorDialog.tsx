import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";

export function DirectorDialog({title, children, close}: {title:string; children:ReactNode; close:()=>void}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  return <dialog ref={ref} className="dc-dialog" aria-label={title}
    onCancel={close} onClick={event => {if (event.target === ref.current) close();}}>
    <section>
      <div className="dc-row"><h2>{title}</h2><button className="dc-btn dc-icon" aria-label="Закрыть" onClick={close}><X/></button></div>
      {children}
    </section>
  </dialog>;
}

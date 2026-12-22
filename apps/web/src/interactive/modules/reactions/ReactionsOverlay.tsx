import { usePresentationStore } from "../../../store/presentationStore";

export function ReactionsOverlay({ qr = false }: {qr:boolean}) {
  const reactions = usePresentationStore((s) => s.reactions);

  return (
    <div className="stage-reactions" aria-hidden="true" data-qr={qr}>
      {reactions.map((r) => (
        <span
          key={r.id}
          className="reaction-float"
          style={{ left: `${r.xPercent}%` }}
        >
          {r.emoji}
        </span>
      ))}
    </div>
  );
}

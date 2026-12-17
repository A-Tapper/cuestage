import { usePresentationStore } from "../../../store/presentationStore";

export function ReactionsOverlay() {
  const reactions = usePresentationStore((s) => s.reactions);

  return (
    <div className="absolute right-[322px] bottom-[36px] w-[220px] h-[240px] pointer-events-none z-20 overflow-hidden">
      {reactions.map((r) => (
        <span
          key={r.id}
          className="reaction-float absolute bottom-0 text-[34px] select-none"
          style={{ left: `${r.xPercent}%` }}
        >
          {r.emoji}
        </span>
      ))}
    </div>
  );
}

import { REACTION_EMOJIS, type ReactionEmoji } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";

interface ReactionsAudienceBarProps {
  enabled: boolean;
}

export function ReactionsAudienceBar({ enabled }: ReactionsAudienceBarProps) {
  const send = (emoji: ReactionEmoji) => {
    if (!enabled) return;
    getSocket()?.emit("reactions:send", { emoji });
  };

  return (
    <div className="aurora-card px-3 py-2 flex items-center justify-between gap-2">
      <span className="text-[11px] text-slate-400 pl-1">
        {enabled ? "Реакции на экран:" : "Реакции на паузе"}
      </span>
      <div className="flex items-center gap-1.5">
        {REACTION_EMOJIS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            disabled={!enabled}
            onClick={() => send(emoji)}
            className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 text-xl flex items-center justify-center hover:bg-white/15 active:scale-90 disabled:opacity-35 transition"
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

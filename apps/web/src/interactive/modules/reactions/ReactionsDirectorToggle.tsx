import { Sparkles } from "lucide-react";
import { getSocket } from "../../../app/socketClient";

interface ReactionsDirectorToggleProps {
  enabled: boolean;
}

export function ReactionsDirectorToggle({ enabled }: ReactionsDirectorToggleProps) {
  return (
    <button
      type="button"
      onClick={() => getSocket()?.emit("reactions:toggle", { enabled: !enabled })}
      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-xs font-semibold transition ${
        enabled
          ? "bg-emerald-500/15 border-emerald-400/50 text-emerald-200"
          : "bg-white/5 border-white/15 text-slate-300"
      }`}
    >
      <span className="flex items-center gap-2">
        <Sparkles className="w-4 h-4" />
        Живые реакции в Zoom
      </span>
      <span>{enabled ? "Включены" : "Отключены"}</span>
    </button>
  );
}

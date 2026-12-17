import { Smile } from "lucide-react";
import { getSocket } from "../../../app/socketClient";

export function ReactionsDirectorToggle({ enabled }: {enabled:boolean}) {
  return <button className="dc-toggle" role="switch" aria-checked={enabled}
    onClick={() => getSocket()?.connected && getSocket()?.emit("reactions:toggle", { enabled: !enabled })}>
    <Smile size={18}/>Реакции на экране<span/>
  </button>;
}

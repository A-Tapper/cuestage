import { useEffect, useState } from "react";
import { REACTION_EMOJIS } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";

export function ReactionsAudienceBar({ enabled }: { enabled: boolean }) {
  const [sent, setSent] = useState<{emoji:string} | null>(null);
  useEffect(() => {
    if (!sent) return;
    const timer = window.setTimeout(() => setSent(null), 650);
    return () => window.clearTimeout(timer);
  }, [sent]);
  return <footer className="aud-reactions">
    <div className="aud-flex">
      <small>{enabled ? "Реакции" : "На паузе"}</small>
      {REACTION_EMOJIS.map(emoji => (
        <button type="button" key={emoji} disabled={!enabled} data-active={sent?.emoji === emoji}
          aria-label={"Реакция " + emoji} onClick={() => {
            const socket = getSocket();
            if (socket?.connected) {
              socket.emit("reactions:send", {emoji});
              setSent({emoji});
            }
          }}>{emoji}</button>
      ))}
    </div>
  </footer>;
}

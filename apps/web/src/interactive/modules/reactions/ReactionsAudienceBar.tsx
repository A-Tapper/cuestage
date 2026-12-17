import { REACTION_EMOJIS } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";

export function ReactionsAudienceBar({ enabled }: { enabled: boolean }) {
  return <footer className="aud-reactions">
    <div className="aud-flex">
      <small>{enabled ? "Реакции" : "На паузе"}</small>
      {REACTION_EMOJIS.map(emoji => (
        <button type="button" key={emoji} disabled={!enabled}
          onClick={() => getSocket()?.emit("reactions:send", {emoji})}>{emoji}</button>
      ))}
    </div>
  </footer>;
}

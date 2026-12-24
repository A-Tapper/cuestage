import { useEffect, useRef, useState } from "react";
import { Volume2, VolumeX } from "lucide-react";
import type { SoundCommand } from "@annual/shared";
import { getSocket } from "../../../app/socketClient";
import { SoundPlayer } from "./player";
import { usePopupAudio } from "./PopupAudio";

export function StageSound({ connected, live, popup }: { connected:boolean; live:boolean; popup?:string }) {
  const player = useRef<SoundPlayer | null>(null);
  const [status,setStatus] = useState<"off"|"loading"|"ready"|"failed"|"blocked">("off");
  usePopupAudio(popup, "sound", status, () => { if (connected) void toggle(); });
  const enabled = status === "ready";
  useEffect(() => () => {
    player.current?.close();
    player.current = null;
  }, []);
  useEffect(() => {
    const socket = getSocket();
    const output = player.current;
    if (!socket || !connected || !enabled || !output) return;
    const play = (command: SoundCommand) => output.command(command);
    socket.on("sound:command",play);
    socket.emit("sound:ready",true);
    return () => {
      socket.off("sound:command",play);
      if (socket.connected) socket.emit("sound:ready",false);
      output.stop();
    };
  },[connected, enabled]);
  useEffect(() => { player.current?.stop(); }, [live]);

  async function toggle() {
    if (player.current) {
      player.current.close();
      player.current = null;
      if (enabled || status === "loading") {
        setStatus("off");
        return;
      }
    }
    setStatus("loading");
    let output: SoundPlayer | null = null;
    let timeout: number | undefined;
    try {
      output = new SoundPlayer(() => {
        if (output && player.current === output && !output.ready) {
          setStatus(previous => previous === "ready" ? "off" : previous);
        }
      });
      player.current = output;
      // Some browsers leave resume() pending instead of rejecting without a local gesture.
      if (popup) timeout = window.setTimeout(() => {
        if (output && player.current === output && output.suspended) {
          player.current = null;
          output.close();
          setStatus("blocked");
        }
      }, 1500);
      await output.prepare();
      if (player.current !== output) return;
      if (!output.ready) throw new Error("Audio unavailable");
      setStatus("ready");
    } catch (error) {
      if (player.current !== output) return;
      output?.close();
      player.current = null;
      setStatus(error instanceof DOMException && error.name === "NotAllowedError" ? "blocked" : "failed");
    } finally {
      window.clearTimeout(timeout);
    }
  }
  return <button disabled={!connected} aria-pressed={enabled} onClick={toggle}
    title={enabled ? "Отключить звуки ведущего на этом экране" : "Разрешить звуки ведущего на этом экране"}>
    {enabled ? <Volume2/> : <VolumeX/>}
    {enabled ? "Звуки включены" : status === "loading" ? "Загрузка звуков…" :
      status === "failed" ? "Ошибка звука · Повторить" : "Включить звуки"}
  </button>;
}

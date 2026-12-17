import { useEffect, useRef, useState } from "react";
import { getSocket, type AppSocket } from "../app/socketClient";

type Receipt = {ok: boolean; message?: string};
type Request = (socket: AppSocket, ack: (result: Receipt) => void) => void;

// Don't queue a vote or question on a disconnected socket. The next round
// may already be open by the time the connection comes back.
export function useSubmission() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const timer = useRef<number | null>(null);
  useEffect(() => () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  }, []);

  function send(request: Request, onSuccess?: () => void) {
    if (timer.current !== null) return;
    const socket = getSocket();
    if (!socket?.connected) {
      setError("Нет связи. Проверьте подключение и повторите отправку.");
      return;
    }
    setPending(true);
    setError("");
    const timeout = window.setTimeout(() => {
      timer.current = null;
      setPending(false);
      setError("Нет подтверждения. Проверьте, пришёл ли ответ, и попробуйте ещё раз.");
    }, 7500);
    timer.current = timeout;
    request(socket, result => {
      if (timer.current !== timeout) return;
      window.clearTimeout(timeout);
      timer.current = null;
      setPending(false);
      if (result.ok) onSuccess?.();
      else setError(result.message || "Не удалось отправить. Попробуйте ещё раз.");
    });
  }
  return {pending, error, send};
}

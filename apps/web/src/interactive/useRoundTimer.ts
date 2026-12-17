import { useEffect, useState } from "react";
import type { QuizState } from "@annual/shared";

export function useRoundTimer(state: QuizState) {
  const deadline = state.phase === "open" ? state.endsAt : null;
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!deadline) return;
    setNow(Date.now());
    const timer = window.setInterval(() => {
      setNow(Date.now());
      if (Date.now() >= deadline) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [deadline]);
  return deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
}

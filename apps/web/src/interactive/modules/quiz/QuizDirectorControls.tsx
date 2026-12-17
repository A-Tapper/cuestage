import type { QuizConfig, QuizState } from "@annual/shared";
import { RoundControls } from "../../RoundControls";
import { useRoundTimer } from "../../useRoundTimer";

export function QuizDirectorControls({config,state}: {config:QuizConfig; state:QuizState}) {
  const seconds = useRoundTimer(state);
  return <RoundControls state={state} seconds={state.phase === "idle" ? config.durationSec : seconds}/>;
}

import type { QuizConfig, QuizState } from "@annual/shared";
import { RoundControls } from "../../RoundControls";
import { useRoundTimer } from "../../useRoundTimer";

export function QuizDirectorControls({
  config,
  state,
  metaLabel
}: {
  config: QuizConfig;
  state: QuizState;
  metaLabel?: string;
}) {
  const seconds = useRoundTimer(state);
  return <RoundControls state={state} seconds={state.phase === "idle" ? config.durationSec : seconds} metaLabel={metaLabel} />;
}

import type { DesignId, LeaderboardEntry, QuizConfig, QuizState } from "@annual/shared";
import { LiveStage } from "../../LiveStage";
import { useRoundTimer } from "../../useRoundTimer";

interface QuizStageWidgetProps {
  config: QuizConfig;
  state: QuizState;
  leaderboard: LeaderboardEntry[];
  design?: DesignId;
  joinUrl?: string;
  metaLabel?: string;
}

export function QuizStageWidget(props: QuizStageWidgetProps) {
  const seconds = useRoundTimer(props.state);
  return <LiveStage {...props} seconds={props.state.phase === "open" && props.state.endsAt === null ? props.config.durationSec : seconds} />;
}

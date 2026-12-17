import type { DesignId, PollConfig, PollState } from "@annual/shared";
import { LiveStage } from "../../LiveStage";

interface PollStageWidgetProps {
  config: PollConfig;
  state: PollState;
  design?: DesignId;
  joinUrl?: string;
}

export function PollStageWidget(props: PollStageWidgetProps) {
  return <LiveStage {...props} />;
}

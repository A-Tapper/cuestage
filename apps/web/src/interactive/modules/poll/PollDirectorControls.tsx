import type { PollState } from "@annual/shared";
import { RoundControls } from "../../RoundControls";

export function PollDirectorControls({state}: {state: PollState}) {
  return <RoundControls state={state}/>;
}

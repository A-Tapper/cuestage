import type { InteractiveSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { renderInteractiveStage } from "../../interactive/registry";
import { LiveAppearance } from "../../interactive/LiveAppearance";

interface Props {
  slide: Extract<Slide, { layout: "interactive" }>;
  deck: PublicPresentationConfig;
  interactive: InteractiveSnapshot;
}

export function InteractiveStageLayout({ slide, deck, interactive }: Props) {
  return <LiveAppearance style={slide.data.style}>
    {renderInteractiveStage(slide, deck, interactive) ?? <div className="flex-1 grid place-items-center text-3xl">Вопрос пока недоступен</div>}
  </LiveAppearance>;
}

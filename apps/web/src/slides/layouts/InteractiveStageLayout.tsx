import type { InteractiveSnapshot, PublicPresentationConfig, Slide } from "@annual/shared";
import { renderInteractiveStage } from "../../interactive/registry";

interface Props {
  slide: Extract<Slide, { layout: "interactive" }>;
  deck: PublicPresentationConfig;
  interactive: InteractiveSnapshot;
}

export function InteractiveStageLayout({ slide, deck, interactive }: Props) {
  return <>{renderInteractiveStage(slide, deck, interactive) ?? <div className="flex-1 grid place-items-center bg-[#ede8f6] text-[#1f1b2e] text-3xl">Вопрос пока недоступен</div>}</>;
}

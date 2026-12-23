import type { CSSProperties, ReactNode } from "react";
import type { BentoItem, DesignId, ImageFitMode, Product, Slide } from "@annual/shared";

export type Props = {
  slide: Slide;
  design: DesignId;
  stepIndex: number;
  ordinal?: number;
  staticFrame?: boolean;
  showAllSteps?: boolean;
  product?: Product;
};

// The same ordering applies in Studio, the local editor and the exported deck.
export function sectionOrdinal(slides: readonly { designLayout?: string }[], index: number) {
  let ordinal = 1;
  for (let i = 0; i < index; i++) if (slides[i]?.designLayout === "section") ordinal++;
  return ordinal;
}

export const size = (px: number) => px / 19.2 + "cqw";
export const delay = (i: number) => ({ animationDelay: Math.min(0.6 + i * 0.11, 1.45) + "s" });

// Keep a short preposition with the next word, without changing copied text,
// the author's line breaks, or the colour and animation of individual words.
const prefix = /^(в|во|на|к|ко|с|со|у|о|об|от|до|по|из|за|и|а|но|не|для|без|при|под|над|про|или|из-за|the|to|of|in|and)$/iu;

function titleWords(text: string) {
  const words = text.split(/(\s+)/);
  const accent = Math.max(2, words.length - (words.length > 7 ? 5 : 3));
  const tokens = words.map((word, i) => i % 2 ? word : (
    <span className={i >= accent ? "ho-word ho-accent" : "ho-word"} key={i}
      style={{ animationDelay: Math.min(.2 + i * .025, .8) + "s" }}>{word}</span>
  ));
  const result: ReactNode[] = [];
  for (let i = 0; i < words.length; i += 2) {
    const start = i;
    while (words[i+2] && prefix.test(words[i]) && !words[i+1].includes("\n")) i += 2;
    if (start === i) result.push(tokens[i]);
    else result.push(<span className="ho-phrase" key={"phrase-" + start}>{tokens.slice(start, i+1)}</span>);
    result.push(tokens[i+1]);
  }
  return result;
}

export function Heading({ text, badge, lead, large, kpi }: {
  text: string;
  badge?: string;
  lead?: string;
  large?: number;
  kpi?: boolean;
}) {
  if (!text?.trim() && !badge?.trim() && !lead?.trim()) return null;
  const titleSize = large ?? (text?.length > 68 ? 60 : text?.length > 45 ? 76 : 92);
  return <div className="ho-heading">
    {badge?.trim() && <div className="ho-badge ho-up">{badge}</div>}
    {text?.trim() && <h2 data-kpi={kpi ? "headline" : undefined} style={{ "--title-size": size(titleSize) } as CSSProperties}>
      {titleWords(text)}
    </h2>}
    {lead?.trim() && <p data-kpi={kpi ? "summaryText" : undefined} className="ho-lead ho-up">{lead}</p>}
  </div>;
}

export type Story = {
  headline: string;
  badge?: string;
  lead?: string;
  items: BentoItem[];
  imageUrl?: string;
  imageFit?: ImageFitMode;
  spotlight?: boolean;
  revealImagesOnFocus?: boolean;
  revealAllAtEnd?: boolean;
  quizCorrectIndex?: number | null;
  footer?: string;
};

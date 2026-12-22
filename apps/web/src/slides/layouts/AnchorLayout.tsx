import type { Slide } from "@annual/shared";

interface Props {
  slide: Extract<Slide, { layout: "anchor" }>;
}

export function AnchorLayout({ slide }: Props) {
  return (
    <div className="flex-1 flex flex-col items-center justify-center text-center px-12 py-4">
      <div className="max-w-[920px] space-y-5">
        {slide.data.eyebrow && (
          <div className="inline-flex st-pill px-4 py-1.5 text-xs font-bold uppercase tracking-[0.2em]">
            {slide.data.eyebrow}
          </div>
        )}

        {slide.data.bigValue?.trim() && <div className="st-chapter-num tabular text-[132px] leading-[0.95] tracking-tight">
          {slide.data.bigValue}
        </div>}

        <h2 className="text-[48px] font-black tracking-tight leading-[1.08] st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>

        {slide.data.subtext?.trim() && (
          <p className="text-[22px] st-muted font-light leading-relaxed max-w-[700px] mx-auto whitespace-pre-line">
            {slide.data.subtext}
          </p>
        )}
      </div>
    </div>
  );
}

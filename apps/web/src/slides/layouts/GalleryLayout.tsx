import type { Product, Slide } from "@annual/shared";
import { StyledMedia } from "./StyledMedia";

interface Props {
  slide: Extract<Slide, { layout: "gallery" }>;
  product: Product | undefined;
  stepIndex: number;
}

export function GalleryLayout({ slide, product, stepIndex }: Props) {
  const items = slide.data.items.slice(0, 4);
  const count = items.length;
  const spotlightActive = Boolean(slide.data.spotlightSteps) && stepIndex > 0;
  const focusedIdx = spotlightActive ? stepIndex - 1 : -1;

  const gridClass =
    count <= 1
      ? "grid-cols-1 gap-5"
      : count === 2
        ? "grid-cols-2 gap-5"
        : count === 3
          ? "grid-cols-3 gap-5"
          : "grid-cols-2 grid-rows-2 gap-4";

  return (
    <div className="flex-1 flex flex-col justify-between py-2 gap-5 min-h-0">
      <div className="max-w-[860px] shrink-0">
        <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
          {product ? `${product.code} · ${product.name}` : "Галерея"}
        </span>
        <h2 className="text-[40px] font-black tracking-tight leading-tight mt-1 st-text whitespace-pre-line">
          {slide.data.headline}
        </h2>
        {slide.data.subtitle?.trim() && (
          <p className="text-base st-muted mt-1 whitespace-pre-line">{slide.data.subtitle}</p>
        )}
      </div>

      <div className={`grid ${gridClass} flex-1 min-h-0`}>
        {items.map((item, idx) => {
          const isFocused = focusedIdx === idx;
          const isDimmed = spotlightActive && !isFocused;

          return (
            <div
              key={idx}
              className={`st-card ${count === 4 ? "p-3" : "p-4"} flex flex-col gap-2.5 min-h-0`}
              style={{
                opacity: isDimmed ? 0.24 : 1,
                filter: isDimmed ? "grayscale(0.85)" : "none",
                transform: isFocused ? "scale(1.02)" : "scale(1)",
                borderColor: isFocused ? "var(--p-accent)" : undefined
              }}
            >
              <div className="flex-1 min-h-0 rounded-xl overflow-hidden border st-border flex items-center justify-center relative">
                {item.url ? (
                  <StyledMedia
                    kind="image"
                    src={item.url}
                    alt={item.caption || item.tag || `Фото ${idx + 1}`}
                    fit={item.fit ?? "contain"}
                    mediaStyle={item.mediaStyle}
                    className="absolute inset-0 w-full h-full"
                  />
                ) : (
                  <div className="text-xs st-muted text-center px-4">
                    Загрузите изображение #{idx + 1} в редакторе
                  </div>
                )}
                {item.tag?.trim() && (
                  <span className="absolute top-2.5 left-2.5 st-pill px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider backdrop-blur-md">
                    {item.tag}
                  </span>
                )}
              </div>

              {item.caption?.trim() && (
                <div className="text-sm font-medium st-text leading-snug shrink-0 px-1 whitespace-pre-line">
                  {item.caption}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

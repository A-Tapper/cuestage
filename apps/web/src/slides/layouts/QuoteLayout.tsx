import type { Product, Slide } from "@annual/shared";
import { getImageFitClass } from "./imageFitClass";

interface Props {
  slide: Extract<Slide, { layout: "quote" }>;
  product: Product | undefined;
}

export function QuoteLayout({ slide }: Props) {
  const { eyebrow, quote, author, role, company, avatarUrl, imageFit } = slide.data;
  const quoteSize =
    quote.length > 165 ? "text-[30px] leading-[1.35]" : "text-[38px] leading-[1.28]";
  const hasFooter = Boolean(author?.trim() || role?.trim() || company?.trim() || avatarUrl);

  return (
    <div className="flex-1 flex flex-col justify-center py-4">
      <div className="st-card p-10 md:p-12 relative overflow-hidden flex flex-col justify-between gap-8 min-h-[440px]">
        <div
          className="absolute -top-6 right-10 text-[180px] font-serif leading-none pointer-events-none select-none opacity-15 st-accent-text"
          aria-hidden="true"
        >
          ”
        </div>

        <div className="relative z-10 flex flex-col gap-5 max-w-[980px] my-auto">
          {eyebrow && eyebrow.trim() && (
            <div className="flex items-center gap-3">
              <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
                {eyebrow}
              </span>
            </div>
          )}

          <blockquote className={`font-bold tracking-tight st-text whitespace-pre-line ${quoteSize}`}>
            «{quote}»
          </blockquote>
        </div>

        {hasFooter && (
          <div className="relative z-10 flex items-center gap-4 pt-6 border-t st-border min-w-0">
            {avatarUrl ? (
              <div className="w-16 h-16 rounded-2xl overflow-hidden border st-border bg-black/20 shrink-0 flex items-center justify-center">
                <img
                  src={avatarUrl}
                  alt={author || "Портрет"}
                  className={getImageFitClass(imageFit ?? "contain")}
                />
              </div>
            ) : (
              author?.trim() && (
                <div className="w-14 h-14 rounded-2xl st-pill flex items-center justify-center text-xl font-black shrink-0">
                  {author.trim().slice(0, 1).toUpperCase()}
                </div>
              )
            )}
            <div className="min-w-0">
              {author?.trim() && (
                <div className="text-xl font-bold st-text truncate">{author}</div>
              )}
              {(role?.trim() || company?.trim()) && (
                <div className="text-sm st-muted truncate">
                  {[role?.trim(), company?.trim()].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

import type { Product, Slide } from "@annual/shared";
import { Code2, Film, Globe, ImageIcon } from "lucide-react";
import { getImageFitClass } from "./imageFitClass";

interface Props {
  slide: Extract<Slide, { layout: "sandbox" }>;
  product: Product | undefined;
}

export function SandboxLayout({ slide, product }: Props) {
  const { mode, mediaUrl, imageFit, embedUrl, htmlCode, headline, caption } = slide.data;
  const resolvedFit = imageFit ?? "contain";
  const fitClass = getImageFitClass(resolvedFit);

  return (
    <div className="flex-1 h-full min-h-0 overflow-hidden flex flex-col justify-between py-2 gap-3">
      {headline && (
        <div className="max-w-[820px] shrink-0">
          <span className="text-xs uppercase tracking-widest font-semibold st-accent-text">
            {product ? `${product.code} · ${product.name} · Свободный холст` : "Свободный холст"}
          </span>
          <h2 className="text-[38px] font-black tracking-tight leading-tight mt-0.5 st-text">
            {headline}
          </h2>
        </div>
      )}

      <div className="flex-1 min-h-0 w-full st-card p-2 rounded-3xl overflow-hidden flex flex-col">
        <div className="relative flex-1 min-h-0 w-full rounded-[18px] overflow-hidden flex items-center justify-center">
          {mode === "video" &&
            (mediaUrl ? (
              <video
                key={mediaUrl}
                src={mediaUrl}
                autoPlay
                loop
                muted
                playsInline
                style={{ objectFit: resolvedFit }}
                className={`absolute inset-0 w-full h-full bg-black ${fitClass}`}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 st-muted text-sm">
                <Film className="w-10 h-10 st-accent-text opacity-70" />
                <span>Загрузите MP4/WebM видео (без звука, зацикленное)</span>
              </div>
            ))}

          {mode === "image" &&
            (mediaUrl ? (
              <img
                src={mediaUrl}
                alt={headline || "Изображение"}
                style={{ objectFit: resolvedFit }}
                className={`absolute inset-0 w-full h-full ${fitClass}`}
              />
            ) : (
              <div className="flex flex-col items-center gap-2 st-muted text-sm">
                <ImageIcon className="w-10 h-10 st-accent-text opacity-70" />
                <span>Загрузите изображение или мем для свободного холста</span>
              </div>
            ))}

          {mode === "embed" &&
            (embedUrl ? (
              <iframe
                src={embedUrl}
                title={headline || "Встроенный фрейм"}
                className="absolute inset-0 w-full h-full bg-white border-0"
                allow="fullscreen"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 st-muted text-sm">
                <Globe className="w-10 h-10 st-accent-text opacity-70" />
                <span>Укажите URL прототипа Figma или дашборда</span>
              </div>
            ))}

          {mode === "html" &&
            (htmlCode ? (
              <iframe
                sandbox=""
                srcDoc={htmlCode}
                title={headline || "HTML-блок"}
                className="absolute inset-0 w-full h-full bg-transparent border-0"
              />
            ) : (
              <div className="flex flex-col items-center gap-2 st-muted text-sm">
                <Code2 className="w-10 h-10 st-accent-text opacity-70" />
                <span>Вставьте HTML-фрагмент в редакторе</span>
              </div>
            ))}
        </div>
      </div>

      {caption && (
        <p className="text-center text-sm st-muted max-w-[820px] mx-auto shrink-0">{caption}</p>
      )}
    </div>
  );
}

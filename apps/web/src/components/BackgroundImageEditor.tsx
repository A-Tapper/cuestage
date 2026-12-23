import type { Slide, SlideBackgroundImage } from "@annual/shared";
import { pictureTone, slidePicture } from "../design-system/stageAppearance";
import { ImageUploader } from "./ImageUploader";

type Props = {
  slide: Slide;
  ink?: string;
  authHeaders: Record<string, string>;
  onChange: (value: SlideBackgroundImage | undefined) => void;
};

export function BackgroundImageEditor({ slide, ink, authHeaders, onChange }: Props) {
  const image = slidePicture(slide);
  const tone = image ? pictureTone(image, slide, ink) : 0;
  return <div className="cs-fields cs-picture" role="group" aria-label="Картинка на фоне">
    {slide.layout === "canvas" && slide.data.elements.length === 0 && slide.data.backgroundImageUrl &&
      <p className="cs-tip">Исходный слайд — единая картинка. Новый фон скроет её вместе с текстом. Уберите новый фон, чтобы вернуть оригинал.</p>}
    <ImageUploader key={slide.id} label="Картинка на фоне" uploadOnly authHeaders={authHeaders}
      imageUrl={image?.url} imageFit={image?.fit ?? "cover"} showFitToggle={!!image}
      onChangeUrl={url => onChange(url ? {url, fit: image?.fit ?? "cover", tone} : undefined)}
      onChangeFit={fit => image && onChange({...image, fit})}/>
    {image && <>
      <label>Освещение · {tone > 0 ? "+" : ""}{tone}%
        <input aria-label="Освещение фона" type="range" min={-90} max={90} value={tone}
          onChange={event => onChange({...image, tone: event.currentTarget.valueAsNumber})}/>
      </label>
      <div className="ep-hint flex items-center justify-between">
        <span>Темнее</span>
        <button type="button" className="ep-link" disabled={!tone}
          onClick={() => onChange({...image, tone: 0})}>Оригинал</button>
        <span>Светлее</span>
      </div>
    </>}
    {slide.layout === "sandbox" && <p className="ep-hint">Фон виден в свободной области вокруг содержимого блока.</p>}
  </div>;
}

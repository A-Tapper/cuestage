import { useState } from "react";
import { backgroundHex } from "../design-system/stageAppearance";

const colors = ["#ffffff", "#ede8f6", "#f7f3ea", "#ffdd2d", "#5848c3", "#2b1d86", "#06110d", "#050814"];

export function InteractiveBackground({ color, custom, onChange }: {
  color: string;
  custom: boolean;
  onChange: (value?: string) => void;
}) {
  const [draft, setDraft] = useState<string>();
  const invalid = draft !== undefined && !backgroundHex(draft);
  return (
    <fieldset className="space-y-2 min-w-0">
      <legend className="ep-label">Цвет фона</legend>
      <div className="flex items-center flex-wrap gap-2">
        <input
          type="color"
          aria-label="Цвет фона слайда"
          title="Выбрать цвет фона"
          value={color}
          onChange={event => onChange(event.currentTarget.value)}
          className="ep-color"
        />
        <input
          type="text"
          aria-label="HEX-код фона"
          aria-invalid={invalid}
          placeholder="#RRGGBB"
          spellCheck={false}
          value={draft ?? color.toUpperCase()}
          onFocus={event => event.currentTarget.select()}
          onChange={event => {
            const value = event.currentTarget.value.trim();
            const hex = value.startsWith("#") ? value : "#" + value;
            setDraft(value ? hex : "");
            if (backgroundHex(hex)) onChange(hex);
          }}
          onBlur={() => setDraft(undefined)}
          onKeyDown={event => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className="ep-input ep-code" style={{ width: 112 }}
        />
        {custom && (
          <button type="button" className="ep-link" onClick={() => onChange()}>
            Сбросить фон
          </button>
        )}
      </div>
      {invalid && <p role="status" className="ep-error">Введите 6 цифр или букв от A до F.</p>}
      <div className="flex flex-wrap gap-2">
        {colors.map(hex => (
          <button
            key={hex}
            type="button"
            aria-label={`Фон ${hex}`}
            title={hex}
            aria-pressed={custom && color.toLowerCase() === hex}
            onClick={() => onChange(hex)}
            className="ep-swatch"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </fieldset>
  );
}

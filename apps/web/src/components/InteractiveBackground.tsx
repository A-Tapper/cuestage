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
      <legend className="text-xs text-slate-300">Цвет фона</legend>
      <div className="flex items-center flex-wrap gap-2">
        <input
          type="color"
          aria-label="Цвет фона слайда"
          title="Выбрать цвет фона"
          value={color}
          onChange={event => onChange(event.currentTarget.value)}
          className="w-10 h-9 p-0.5 cursor-pointer rounded-lg border border-white/20 bg-transparent"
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
          className="w-28 rounded-lg px-3 py-2 font-mono text-xs"
        />
        {custom && (
          <button type="button" className="text-xs underline text-slate-400" onClick={() => onChange()}>
            Сбросить фон
          </button>
        )}
      </div>
      {invalid && <p role="status" className="text-xs text-rose-400">Введите 6 цифр или букв от A до F.</p>}
      <div className="flex flex-wrap gap-2">
        {colors.map(hex => (
          <button
            key={hex}
            type="button"
            aria-label={`Фон ${hex}`}
            title={hex}
            aria-pressed={custom && color.toLowerCase() === hex}
            onClick={() => onChange(hex)}
            className="w-6 h-6 rounded-full border border-slate-400/40 aria-pressed:ring-2 aria-pressed:ring-violet-500 aria-pressed:ring-offset-2"
            style={{ backgroundColor: hex }}
          />
        ))}
      </div>
    </fieldset>
  );
}

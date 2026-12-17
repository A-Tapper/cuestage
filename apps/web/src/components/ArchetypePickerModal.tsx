import { SLIDE_ARCHETYPES, type ArchetypeCategory, type SlideLayout } from "@annual/shared";
import { X } from "lucide-react";

interface ArchetypePickerModalProps {
  open: boolean;
  onClose: () => void;
  onPick: (layout: SlideLayout, kind?: "poll" | "quiz") => void;
}

const CATEGORIES: ArchetypeCategory[] = [
  "Фокус",
  "Данные",
  "Медиа",
  "Свободный холст",
  "Интерактив"
];

export function ArchetypePickerModal({ open, onClose, onPick }: ArchetypePickerModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="aurora-card w-full max-w-3xl max-h-[85vh] overflow-y-auto p-6 space-y-5 shadow-2xl">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-white">Выберите шаблон (архетип) слайда</h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Все шаблоны автоматически адаптируются под выбранную тему настроения
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4">
          {CATEGORIES.map((cat) => {
            const items = SLIDE_ARCHETYPES.filter((a) => a.category === cat);
            return (
              <div key={cat} className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wider text-amber-300">
                  {cat}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2.5">
                  {items.map((item, idx) => (
                    <button
                      key={`${item.layout}-${item.kind ?? idx}`}
                      type="button"
                      onClick={() => onPick(item.layout, item.kind)}
                      className="aurora-card-subtle p-3.5 text-left hover:border-amber-400/60 hover:bg-white/10 transition flex flex-col justify-between gap-1.5"
                    >
                      <div className="text-sm font-bold text-white">{item.label}</div>
                      <div className="text-[11px] text-slate-300 leading-snug">{item.description}</div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

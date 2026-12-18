import { useState } from "react";
import { SLIDE_ARCHETYPES, createDefaultSlide, type DesignId, type SlideLayout } from "@annual/shared";
import { GalleryHorizontal, MessageCircleQuestion, MonitorPlay } from "lucide-react";
import { HandoffSlide, usesHandoff } from "../handoff/HandoffSlide";
import { EditorDialog } from "../local/EditorDialog";

interface ArchetypePickerModalProps {
  open: boolean;
  onClose: () => void;
  onPick: (layout: SlideLayout, kind?: "poll" | "quiz" | "quiz-results") => void;
  design?: DesignId;
}
const templates = SLIDE_ARCHETYPES.map((t) => ({
  ...t,
  sample: createDefaultSlide(null, t.layout, t.kind).slide,
}));
const categories = ["Все", ...new Set(templates.map((t) => t.category))];

export function ArchetypePickerModal({ open, onClose, onPick, design }: ArchetypePickerModalProps) {
  const [category, setCategory] = useState("Все");
  if (!open) return null;
  return (
    <EditorDialog
      title="Добавить слайд"
      close={onClose}
      wide
      footer={<p className="le-hint">В примерах показаны учебные данные. Замените их своими.</p>}
    >
      <div className="le-layouts">
        {categories.map((c) => (
          <button key={c} type="button" aria-pressed={category === c} onClick={() => setCategory(c)}>
            {c}
          </button>
        ))}
      </div>
      <div className="le-picker">
        {templates
          .filter((t) => category === "Все" || t.category === category)
          .map(({ sample, layout, kind, label, description }) => {
            const Icon =
              layout === "interactive"
                ? MessageCircleQuestion
                : layout === "canvas"
                  ? GalleryHorizontal
                  : MonitorPlay;
            return (
              <button
                key={layout + kind}
                type="button"
                onClick={() => onPick(layout, kind)}
                aria-label={label}
              >
                <div className="le-sample" aria-hidden="true">
                  {design && usesHandoff({ ...sample, design }) ? (
                    <HandoffSlide design={design} slide={sample} stepIndex={0} staticFrame />
                  ) : (
                    <Icon size={30} />
                  )}
                </div>
                <strong>{label}</strong>
                <small>{description}</small>
              </button>
            );
          })}
      </div>
    </EditorDialog>
  );
}

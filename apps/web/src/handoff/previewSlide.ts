import type { PublicPresentationConfig, Slide } from "@annual/shared";
import { hasActivityStyle } from "../design-system/stageAppearance";

// Keep thumbnails and handouts independent from live counts, timers and join links.
export function previewSlide(deck: PublicPresentationConfig, slide: Slide): Slide {
  if (slide.layout === "interactive" && slide.design && !slide.data.backgroundColor && !hasActivityStyle(slide.data.style) && !slide.bgStyle && !slide.accentOverride) {
    const { interactiveType, interactiveId, headline, subtitle } = slide.data;
    if (interactiveType === "quiz-results") {
      return {
        ...slide,
        layout: "hero",
        data: {
          headline: headline || "Итоги квиза",
          badge: "Итоги квиза",
          lead: subtitle || "Таблица лидеров и набранные баллы доступны в эфире CoreStudio.",
          highlights: [],
        },
      };
    }
    const round = interactiveType === "quiz" ? deck.quizzes[interactiveId] : undefined;
    const config = interactiveType === "quiz" ? round : deck.polls[interactiveId];
    if (config) {
      return {
        ...slide,
        layout: "hero",
        data: {
          headline: config.question || headline,
          badge: round ? round.quizGroupTitle || "Квиз" : "Обсуждение",
          lead: subtitle,
          highlights: config.options.map((option, index) => (index + 1) + ". " + option),
          quizCorrectIndex: round && round.options[round.correctIndex] !== undefined ? round.correctIndex : null,
        },
      };
    }
  }
  return slide;
}

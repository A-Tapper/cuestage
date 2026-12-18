import type { PublicPresentationConfig, Slide } from "@annual/shared";

// Keep thumbnails and handouts independent from live counts, timers and join links.
export function previewSlide(deck: PublicPresentationConfig, slide: Slide): Slide {
  if (slide.layout === "interactive" && slide.design) {
    const { interactiveType, interactiveId, headline, subtitle } = slide.data;
    const round = interactiveType === "quiz" ? deck.quizzes[interactiveId] : undefined;
    const config = interactiveType === "quiz" ? round : deck.polls[interactiveId];
    if (config) {
      return {
        ...slide,
        layout: "hero",
        data: {
          headline: config.question || headline,
          badge: round ? "Квиз" : "Обсуждение",
          lead: subtitle,
          highlights: config.options.map((option, index) => (index + 1) + ". " + option),
          quizCorrectIndex: round && round.options[round.correctIndex] !== undefined ? round.correctIndex : null,
        },
      };
    }
  }
  return slide;
}

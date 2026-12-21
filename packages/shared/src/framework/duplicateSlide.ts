import type { PublicPresentationConfig, Slide } from "../types/deck.js";

// Results point to a whole quiz group. Questions need their own answer state.
export function duplicateSlide(deck: Pick<PublicPresentationConfig,"polls" | "quizzes">, source: Slide, id: string) {
  const slide = structuredClone(source);
  slide.id = id;
  let { polls, quizzes } = deck;
  if (slide.layout === "interactive" && slide.data.interactiveType !== "quiz-results") {
    const { interactiveId, interactiveType } = slide.data;
    const prefix = interactiveType + "-" + id;
    let key = prefix;
    for (let i = 2; polls[key] || quizzes[key]; i++) key = prefix + "-" + i;
    if (interactiveType === "quiz" && quizzes[interactiveId]) {
      quizzes = { ...quizzes, [key]: { ...structuredClone(quizzes[interactiveId]), id: key } };
      slide.data.interactiveId = key;
    } else if (interactiveType === "poll" && polls[interactiveId]) {
      polls = { ...polls, [key]: { ...structuredClone(polls[interactiveId]), id: key } };
      slide.data.interactiveId = key;
    }
  }
  return { slide, polls, quizzes };
}

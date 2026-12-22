import type { Product, Slide } from "../types/deck.js";

type Outline = { products: Pick<Product, "id">[]; slides: Pick<Slide, "id" | "productId">[] };

// The annual template reserves these unassigned slides for its closing block.
export function isStudioFinale(slide: Outline["slides"][number]) {
  return slide.productId === null && slide.id.startsWith("slide-99-");
}

/** Match the Studio outline. Preserve the author's order inside every section. */
export function inStudioOrder<T extends Outline>(deck: T): T {
  if (!deck.products.length || deck.slides.length < 2) return deck;
  const sections = new Map(deck.products.map((product, index) => [product.id, index]));
  const rank = (slide: Outline["slides"][number]) =>
    isStudioFinale(slide) ? deck.products.length : sections.get(slide.productId ?? "") ?? -1;
  const slides = deck.slides;
  for (let i = 1; i < slides.length; i++) {
    if (rank(slides[i]) < rank(slides[i - 1])) {
      return { ...deck, slides: [...slides].sort((a, b) => rank(a) - rank(b)) };
    }
  }
  return deck;
}

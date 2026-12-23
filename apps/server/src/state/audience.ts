import { getOriginalLayout, type OriginalCatalog, type OriginalNode, type PublicPresentationConfig, type Slide } from "@annual/shared";

// Keep the slide positions so a phone can follow navigation. It only renders activities.
function phoneSlide(slide: Slide): Slide {
  const base = { id: slide.id, productId: slide.productId, speakerNotes: "" };
  return slide.layout === "interactive"
    ? { ...base, layout: "interactive", data: slide.data }
    : { ...base, layout: "hero", data: { headline: "", badge: "", lead: "", highlights: [] } };
}

// Older drafts may still contain the previous layout's copy and attachment.
export function stageSlide(slide: Slide): Slide {
  if (slide.layout === "hero" && getOriginalLayout(slide.designLayout) && slide.data.quizCorrectIndex === undefined) {
    return { ...slide, speakerNotes: "", data: {
      headline: slide.data.headline, templateValues: slide.data.templateValues, badge: "", lead: "", highlights: []
    } };
  }
  return { ...slide, speakerNotes: "" };
}

export function viewerDeck(config: PublicPresentationConfig, screen: "phone" | "stage"): PublicPresentationConfig {
  const curtain = { ...config.curtain };
  if (screen === "phone") {
    delete curtain.musicUrl;
    delete curtain.musicVolume;
  }
  return {
    id: config.id, title: config.title, subtitle: config.subtitle, year: config.year,
    bgStyle: config.bgStyle, zoomCleanMode: config.zoomCleanMode, publicUrl: config.publicUrl,
    transitionMs: config.transitionMs,
    curtain, stageKey: "", products: config.products,
    speakers: screen === "phone" ? [] : config.speakers.map(({ id, name, role, initials, productIds }) => ({
      id, name, role, initials, productIds, token: ""
    })),
    slides: config.slides.map(screen === "phone" ? phoneSlide : stageSlide),
    polls: Object.fromEntries(Object.entries(config.polls).map(([id, {targetNumber: _secret, ...poll}]) => [id, poll])),
    quizzes: Object.fromEntries(Object.entries(config.quizzes).map(([id, quiz]) => [
      id, { ...quiz, correctIndex: -1 }
    ]))
  };
}

// A projector needs the compiled structure of just the displayed layouts.
// Remove examples (including original image URLs) replaced on every use of that layout.
export function stageOriginals(catalog: OriginalCatalog, slides: Slide[]): OriginalCatalog {
  const used = new Map<string, Set<string>>();
  for (const slide of slides) {
    const id = slide.designLayout;
    if (slide.layout !== "hero" || !id || !Object.hasOwn(catalog, id) || !getOriginalLayout(id)) continue;
    const edits = new Set(Object.keys(slide.data.templateValues ?? {}));
    const title = catalog[id].slots.find(slot => slot.key === "title");
    if (title && slide.data.headline !== title.value) edits.add("title");
    const previous = used.get(id);
    used.set(id, previous ? new Set([...previous].filter(k => edits.has(k))) : edits);
  }
  return Object.fromEntries([...used].map(([id, replaced]) => {
    const master = catalog[id];
    function clean(node: OriginalNode): OriginalNode {
      if (typeof node === "string") return node;
      if (node.slot && replaced.has(node.slot)) {
        const { src: _src, ...attrs } = node.attrs ?? {};
        // Keep an initial line box for text fitting without sending the example.
        return { ...node, attrs, children: node.tag === "img" ? [] : ["\u00a0"] };
      }
      return node.children ? { ...node, children: node.children.map(clean) } : node;
    }
    return [id, { ...master, nodes: master.nodes.map(clean),
      slots: master.slots.map(slot => replaced.has(slot.key) ? { ...slot, value: "" } : slot) }];
  }));
}

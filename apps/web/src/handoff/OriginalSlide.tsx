import { useLayoutEffect, useRef, type CSSProperties } from "react";
import type { Props } from "./HandoffParts";
import { masters, iconUrl, getOriginalSlots, type OriginalNode } from "./originals";
import { setOriginalText } from "./originalText";
import { updateFigures } from "./originalFigures";
import { renderNeutral } from "./neutral";
import "./neutral.css";
import "./original.css";

const SVG = "http://www.w3.org/2000/svg";

// Only the trusted, build-time compiler defines tags and attributes. A project
// supplies text nodes and embedded raster images, never markup, URLs or CSS.
function instantiate(node: OriginalNode, values: Record<string, string>, inSvg = false): Node {
  if (typeof node === "string") return document.createTextNode(node);
  const svg = inSvg || node.tag === "svg";
  const el = svg ? document.createElementNS(SVG, node.tag) : document.createElement(node.tag);
  for (const [key, value] of Object.entries(node.attrs ?? {})) el.setAttribute(key, value);
  if (node.slot) el.setAttribute("data-field", node.slot);
  const value = node.slot && values[node.slot];
  if (value !== undefined && node.tag === "img") {
    if (value === "") {
      el.setAttribute("hidden", "");
      el.removeAttribute("src");
    }
    else if (/^(data:image\/(png|jpeg|webp);base64,|\/uploads\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$)/.test(value)) el.setAttribute("src", value);
  } else {
    for (const child of node.children ?? []) el.append(instantiate(child, values, svg));
  }
  return el;
}

export function OriginalSlide({ slide, design, staticFrame, showAllSteps, stepIndex }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const id = slide.designLayout!;
  const data = slide.layout === "hero" ? slide.data : undefined;
  const step = (showAllSteps ?? staticFrame) ? Infinity : stepIndex;
  const master = masters[id];
  useLayoutEffect(() => {
    const element = root.current!;
    const frame = element.parentElement!;
    const resize = () => { element.style.transform = `scale(${parseFloat(getComputedStyle(frame).width) / 1920})`; };
    resize();
    const observer = new ResizeObserver(resize);
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!master || !data) return;
    const values = Object.fromEntries(master.slots.map(s => [s.key, s.value]));
    const edits: Record<string, string> = { ...data.templateValues };
    if (values.title !== undefined && data.headline !== values.title) edits.title = data.headline;
    const element = root.current!;
    element.replaceChildren(...master.nodes.map(node => instantiate(node, edits)));
    if (Object.keys(edits).length) {
      setOriginalText(element, edits);
      updateFigures(element, id, values, edits);
    }
  }, [master, id, data?.headline, data?.templateValues]);
  useLayoutEffect(() => {
    const element = root.current!;
    if (!master && data) {
      element.replaceChildren();
      const hasSeries = Object.keys(data.templateValues ?? {}).some(k => k.startsWith("series"));
      renderNeutral(element, id, getOriginalSlots(id).map(slot => {
        const custom = data.templateValues?.[slot.key];
        const value = slot.key === "title" ? data.headline : custom ?? (slot.type === "image" || (hasSeries && slot.key.startsWith("series")) ? "" : slot.value);
        return { ...slot, value, hidden: slot.type === "image" && custom === "" };
      }), step);
    }
    for (const node of element.querySelectorAll<HTMLElement>("[data-step]")) {
      node.classList.toggle("shown", Number(node.dataset.step) <= step);
    }
  }, [master, id, step, data?.headline, data?.templateValues]);
  const masks = Object.fromEntries((master?.masks ?? []).map(key =>
    ["--cue-icon-" + key, "url(" + iconUrl(key) + ")"]));
  return <div className="ho-frame" data-static={staticFrame || undefined}>
    <div ref={root} style={masks as CSSProperties} className={"ho-master ho-orig-" + design} data-original={id} />
  </div>;
}

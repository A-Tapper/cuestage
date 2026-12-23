import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Slide } from "@annual/shared";
import { getOriginalSlots } from "../../handoff/originals";

// Text is edited where it is drawn. Layouts carry no field markers, so the
// element under the pointer is matched to the stored string it shows.
type Path = (string | number)[];
export type TextSource = { root: unknown; set: (path: Path, value: string) => void };
type Hit = { el: HTMLElement; value: string; plain: boolean; save: (value: string) => void };

const norm = (text: string | null) => (text ?? "").replace(/\s+/g, "");
// Quotes a layout draws around a value are not part of the value.
const bare = (text: string) => text.replace(/^[«"“„]/, "").replace(/[»"”]$/, "");
const notText = /^(id|url|html|style|mode|type|color|layout)$|(Url|Id|Fit|Color|Type|Style|Mode)$/;

function leaves(node: unknown, path: Path = [], out: { path: Path; value: string }[] = []) {
  if (typeof node === "string") { if (node.trim()) out.push({ path, value: node }); }
  else if (node && typeof node === "object") {
    for (const [key, value] of Object.entries(node)) {
      if (!notText.test(key)) leaves(value, [...path, Array.isArray(node) ? Number(key) : key], out);
    }
  }
  return out;
}

export function setIn<T>(root: T, path: Path, value: string): T {
  const next = structuredClone(root);
  let node = next as Record<string | number, unknown>;
  for (const key of path.slice(0, -1)) node = (node[key] ??= {}) as Record<string | number, unknown>;
  node[path[path.length - 1]] = value;
  return next;
}

export function findText(target: Element, stage: Element, slide: Slide, sources: TextSource[]): Hit | null {
  // Catalogue layouts mark their own fields.
  const field = target.closest<HTMLElement>("[data-field]");
  if (field && stage.contains(field)) {
    const key = field.dataset.field!;
    const slot = getOriginalSlots(slide.designLayout ?? "").find(s => s.key === key);
    if (slot?.type !== "text" || !(field instanceof HTMLElement) || !sources[0]) return null;
    return { el: field, value: field.textContent ?? "", plain: field.childElementCount > 0, save: value =>
      sources[0].set(key === "title" ? ["headline"] : ["templateValues", key], slot.max ? value.slice(0, slot.max) : value) };
  }
  const all = sources.flatMap(source => leaves(source.root).map(leaf => ({ ...leaf, source, key: norm(leaf.value) })));
  let best: { el: HTMLElement; text: string } | null = null;
  for (let el: Element | null = target; el && el !== stage; el = el.parentElement) {
    const text = norm(el.textContent);
    // The longest match wins: a word of a title is the title, not a badge with the same word.
    if (el instanceof HTMLElement && text && (!best || text.length > best.text.length) &&
        all.some(leaf => leaf.key === text || leaf.key === bare(text))) best = { el, text };
  }
  if (!best) return null;
  const { el, text } = best;
  const same = all.filter(leaf => leaf.key === text || leaf.key === bare(text));
  // Two fields with the same text: the n-th one on the slide is the n-th one in the data.
  const twins = same.length < 2 ? [] : [...stage.querySelectorAll<HTMLElement>("*")].filter(node =>
    norm(node.textContent) === text && ![...node.children].some(child => norm(child.textContent) === text));
  const leaf = same[Math.max(0, Math.min(same.length - 1, twins.findIndex(node => node === el || el.contains(node))))];
  return { el, value: leaf.value, plain: el.childElementCount > 0 || leaf.key !== text,
    save: value => leaf.source.set(leaf.path, value) };
}

export function useInlineText<V extends { slide?: Slide }>(view: V, sources: TextSource[]) {
  const { slide } = view;
  // While a text is edited the browser owns that part of the page: the slide is
  // frozen so React leaves it alone, then drawn anew once the edit ends.
  const [frozen, setFrozen] = useState<V | null>(null);
  const [round, setRound] = useState(0);
  const hover = useRef<HTMLElement | null>(null);
  const enabled = Boolean(slide) && slide!.layout !== "canvas" && slide!.layout !== "sandbox";

  const mark = (el: HTMLElement | null) => {
    if (hover.current === el) return;
    if (hover.current?.dataset.leEdit === "hover") delete hover.current.dataset.leEdit;
    hover.current = el;
    if (el) el.dataset.leEdit = "hover";
  };
  const begin = (target: Element, stage: HTMLElement, x: number, y: number) => {
    const hit = enabled ? findText(target, stage, slide!, sources) : null;
    if (!hit) return false;
    const { el } = hit;
    mark(null);
    if (hit.plain) el.textContent = hit.value;
    try { el.contentEditable = "plaintext-only"; } catch { el.contentEditable = "true"; }
    el.dataset.leEdit = "on";
    el.focus();
    const range = document.caretRangeFromPoint?.(x, y);
    if (range && el.contains(range.startContainer)) { getSelection()?.removeAllRanges(); getSelection()?.addRange(range); }
    const lines = /pre/.test(getComputedStyle(el).whiteSpace);
    let done = false;
    const finish = (save: boolean) => {
      if (done) return;
      done = true;
      for (const br of el.querySelectorAll("br")) br.replaceWith("\n");
      // textContent, not innerText: an uppercase badge keeps the letters as typed.
      let value = (el.textContent ?? "").replace(/\n+$/, "");
      if (!hit.value.includes("\u00a0")) value = value.replace(/\u00a0/g, " ");
      if (save && value !== hit.value) hit.save(value);
      setFrozen(null);
      setRound(n => n + 1);
    };
    el.addEventListener("blur", () => finish(true));
    el.addEventListener("keydown", event => {
      if (event.key === "Escape") finish(false);
      else if (event.key === "Enter" && !event.isComposing && !(lines && event.shiftKey)) { event.preventDefault(); finish(true); }
    });
    // Pasted text keeps no formatting where plaintext-only is not supported.
    el.addEventListener("paste", event => {
      if (el.contentEditable === "plaintext-only") return;
      event.preventDefault();
      document.execCommand("insertText", false, event.clipboardData?.getData("text/plain") ?? "");
    });
    setFrozen(view);
    return true;
  };

  // A click on another text ends the current edit; the next one starts on the redrawn slide.
  const next = useRef<{ stage: HTMLElement; x: number; y: number } | null>(null);
  useEffect(() => {
    const point = next.current;
    next.current = null;
    if (!point) return;
    // Wait for the click to finish moving focus, or it would take the new caret away.
    const timer = setTimeout(() => {
      const target = document.elementFromPoint(point.x, point.y);
      if (target && point.stage.contains(target)) begin(target, point.stage, point.x, point.y);
    });
    return () => clearTimeout(timer);
  }, [round]);

  return {
    view: frozen ?? view,
    round,
    handlers: {
      onMouseOver: (e: MouseEvent<HTMLElement>) => {
        if (enabled && !frozen) mark(findText(e.target as Element, e.currentTarget, slide!, sources)?.el ?? null);
      },
      onMouseLeave: () => { if (!frozen) mark(null); },
      onMouseDown: (e: MouseEvent<HTMLElement>) => {
        if (e.button !== 0) return;
        if (!frozen) { if (begin(e.target as Element, e.currentTarget, e.clientX, e.clientY)) e.preventDefault(); }
        else if (!(e.target as Element).closest("[data-le-edit=on]")) next.current = { stage: e.currentTarget, x: e.clientX, y: e.clientY };
      },
    },
  };
}

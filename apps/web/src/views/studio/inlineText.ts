import { useEffect, useRef, useState, type MouseEvent } from "react";
import type { Slide } from "@annual/shared";
import { getOriginalSlots } from "../../handoff/originals";

// Prefer explicit bindings. Unmarked layouts can only edit unambiguous text.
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
  if (slide.layout === "kpi") {
    const el = target.closest<HTMLElement>("[data-kpi]");
    if (!el || !stage.contains(el) || !sources[0]) return null;
    // Resolve only actual string fields, never a path supplied by the DOM.
    const leaf = leaves(slide.data).find(({ path }) => path.join(".") === el.dataset.kpi);
    if (!leaf) return null;
    return { el, value: leaf.value, plain: el.childElementCount > 0 || el.textContent !== leaf.value,
      save: value => sources[0].set(leaf.path, value) };
  }
  const all = sources.flatMap(source => leaves(source.root).map(leaf => ({ ...leaf, source, key: norm(leaf.value) })));
  let hit: Hit | null = null;
  for (let el: Element | null = target; el && el !== stage; el = el.parentElement) {
    const text = norm(el.textContent);
    if (!(el instanceof HTMLElement) || !text) continue;
    const matched = all.filter(leaf => leaf.key === text || leaf.key === bare(text));
    if (!matched.length) continue;
    // Neither DOM order nor a longer concatenated ancestor identifies the intended field.
    if (matched.length > 1 || (hit && hit.value !== matched[0].value)) return null;
    const leaf = matched[0];
    hit ??= { el, value: leaf.value, plain: el.childElementCount > 0 || leaf.key !== text,
      save: value => leaf.source.set(leaf.path, value) };
  }
  if (!hit) return null;
  // A click beside the text lands on a box that merely wraps it (a slide whose only text
  // is its title). Typing into that box would wipe the slide, so the text itself is edited,
  // and only when the click is on its own line: a picture next to a title is not the title.
  const box = hit.el, text = norm(box.textContent);
  const inner = (node: Element) => [...node.children].find(child => norm(child.textContent) === text);
  let el = box;
  if (inner(box)) {
    let holder: Element = box;
    for (let child = inner(holder); child; child = inner(holder)) holder = child;
    let line = holder;
    while (line !== box && line.parentElement && getComputedStyle(line).display.startsWith("inline")) line = line.parentElement;
    if (!(holder instanceof HTMLElement) || !line.contains(target)) return null;
    el = holder;
  }
  // Word spans and drawn quotes give way to the stored text; a picture or an icon inside stays.
  const media = [...el.querySelectorAll("*")].some(node => !norm(node.textContent));
  const drawn = norm(hit.value) !== text;
  if (media && drawn) return null;
  return { ...hit, el, plain: !media && (el.childElementCount > 0 || drawn) };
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

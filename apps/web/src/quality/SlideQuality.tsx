import { useEffect, useMemo, useState } from "react";
import type { PublicPresentationConfig, Slide } from "@annual/shared";
import { EditorDialog } from "../local/EditorDialog";
import { collectAssets, type Asset } from "../preload/manifest";
import { audit, type Finding } from "./audit";
import "./quality.css";

function inspectText(deck: PublicPresentationConfig) {
  // Measure only text nodes; never mount slide HTML, iframes or players for a review.
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;left:-10000px;top:0;visibility:hidden;contain:strict;box-sizing:border-box;padding:8px 12px;white-space:pre-line;line-height:1.375;overflow:hidden";
  document.body.append(box);
  try {
    return audit(deck, el => {
      box.style.width = `${el.w}px`;
      box.style.height = `${el.h}px`;
      box.style.fontSize = `${el.style?.fontSize ?? 24}px`;
      box.style.fontWeight = el.style?.fontWeight === "black" ? "900" : el.style?.fontWeight === "bold" ? "700" : "400";
      box.style.fontStyle = el.style?.fontStyle ?? "normal";
      box.textContent = el.content ?? "";
      return box.scrollWidth > box.clientWidth + 1 || box.scrollHeight > box.clientHeight + 1;
    });
  } finally { box.remove(); }
}

function useFiles(deck: PublicPresentationConfig) {
  const assets = useMemo(() => collectAssets(deck), [deck]);
  const [results, setResults] = useState<{ failed: Asset[]; pending: boolean }>({ failed: [], pending: true });
  useEffect(() => {
    const cancel = new AbortController();
    const files = assets.filter(a => a.url.startsWith("/"));
    let cursor = 0;
    const failed: Asset[] = [];
    setResults({ failed: [], pending: true });
    async function worker() {
      while (!cancel.signal.aborted && cursor < files.length) {
        const asset = files[cursor++];
        try {
          const response = await fetch(asset.url, { method: "HEAD", cache: "no-store", redirect: "error",
            signal: AbortSignal.any([cancel.signal, AbortSignal.timeout(6000)]) });
          if (!response.ok || response.headers.get("content-type")?.includes("text/html")) failed.push(asset);
        } catch { failed.push(asset); }
      }
    }
    void Promise.all(Array.from({ length: 4 }, worker)).then(() => {
      if (!cancel.signal.aborted) setResults({ failed, pending: false });
    });
    return () => cancel.abort();
  }, [assets]);
  const issues: Finding[] = results.failed.flatMap(asset => (asset.slides.length ? asset.slides : [-1]).map(i => ({
    severity: "error" as const, code: "file", slideId: deck.slides[i]?.id,
    message: `Не удалось проверить файл ${asset.url.split("?")[0].split("/").pop()}. Проверьте подключение или замените файл.`
  })));
  return { issues, pending: results.pending, external: assets.some(a => !a.url.startsWith("/")) };
}

export function SlideQuality({ deck, jump, fix, close, prepare }: {
  deck: PublicPresentationConfig; jump: (slide: Slide) => void; fix: (slide: Slide) => void; close: () => void; prepare: () => void;
}) {
  const findings = useMemo(() => inspectText(deck), [deck]);
  const { issues, pending, external } = useFiles(deck);
  const [errorsOnly, setErrorsOnly] = useState(false);
  const [message, setMessage] = useState("");
  const all = [...findings, ...issues];
  const errors = all.filter(item => item.severity === "error");
  const index = new Map(deck.slides.map((slide, i) => [slide.id, i]));
  const list = (errorsOnly ? errors : all).sort((a,b) => (index.get(a.slideId ?? "") ?? -1) - (index.get(b.slideId ?? "") ?? -1));
  return <EditorDialog title="Качество слайдов" close={close} wide footer={<>
    <button type="button" onClick={close}>Закрыть</button>
    <button type="button" className="le-play" onClick={prepare}>Подготовить к эфиру</button>
  </>}>
    <div className="cs-quality">
      <div className="cs-quality-bar" role="status">
        <strong>Слайдов: {deck.slides.length} · Ошибок: {errors.length} · Замечаний: {all.length - errors.length}</strong>
        <label><input type="checkbox" checked={errorsOnly} onChange={e => setErrorsOnly(e.target.checked)} /> Только ошибки</label>
      </div>
      <p>Размеры текста и контраст проверяются на холсте. На сложных фонах и в импортированных макетах проверьте результат визуально.</p>
      {external && <p>Внешние файлы не запрашивались. Для полной загрузки выберите «Подготовить к эфиру».</p>}
      <div role="status">{pending ? "Проверяем файлы на сервере…" : message}</div>
      {!pending && !list.length && <strong>{errorsOnly ? "Ошибок нет" : "Замечаний не найдено"}</strong>}
      {list.map((item, i) => {
        const number = index.get(item.slideId ?? "");
        const action = item.action;
        return <article key={`${item.slideId}:${item.code}:${i}`}>
          <strong data-level={item.severity}>{item.severity === "error" ? "Ошибка" : "Совет"}</strong>
          <span>{item.message}</span>
          {action && <button type="button" onClick={() => {
            fix(action.apply());
            setMessage(`Слайд ${(number ?? 0) + 1}: ${action.label}. Для отмены закройте проверку и нажмите Ctrl+Z.`);
          }}>{action.label}</button>}
          {number !== undefined && <button type="button" onClick={() => jump(deck.slides[number])}>Слайд {number + 1} →</button>}
        </article>;
      })}
    </div>
  </EditorDialog>;
}

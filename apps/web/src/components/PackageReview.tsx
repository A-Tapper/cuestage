import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import type { CuestagePackageManifest, PublicPresentationConfig, Slide } from "@annual/shared";
import { EditorDialog } from "../local/EditorDialog";
import { importPackageFile, message } from "../team/api";

type Props = {
  file: File;
  deckId: string;
  deck: PublicPresentationConfig;
  version: number;
  headers: Record<string, string>;
  dirty: boolean;
  close: () => void;
  updated: () => void;
};

function title(slide: Slide) {
  return "headline" in slide.data && typeof slide.data.headline === "string" && slide.data.headline
    ? slide.data.headline : slide.layout;
}

async function review(file: File, deck: PublicPresentationConfig) {
  const { default: JSZip } = await import("jszip");
  const zip = await JSZip.loadAsync(file);
  const manifest: CuestagePackageManifest = JSON.parse(await zip.file("manifest.json")?.async("string") || "{}");
  const next: PublicPresentationConfig = JSON.parse(await zip.file("deck.json")?.async("string") || "{}");
  if (!Array.isArray(next.slides) || !next.slides.length) throw new Error("В пакете не найдены слайды.");
  const byId = new Map(deck.slides.map(s => [s.id, s]));
  const incoming = new Set(next.slides.map(s => s.id));
  const removed = deck.slides.filter(s => !incoming.has(s.id));
  const changes = next.slides.flatMap((slide, i) => {
    const old = byId.get(slide.id);
    if (JSON.stringify(old) === JSON.stringify(slide)) return [];
    const label = !old ? "Новый слайд" : title(old) !== title(slide) ? title(old) + " → " + title(slide) :
      old.speakerNotes !== slide.speakerNotes ? "Изменены заметки" :
      JSON.stringify(slide).includes("media/") ? "Проверьте содержимое и медиа" : "Изменено содержимое";
    return [{ id: slide.id, number: i + 1, title: title(slide), label }];
  });
  // Sections and interactive slides have cross-references. Only let users
  // cherry-pick slides if their surrounding structure and settings are unchanged.
  const context = (d: PublicPresentationConfig) => JSON.stringify([
    d.title, d.subtitle, d.year, d.bgStyle, d.zoomCleanMode, d.transitionMs, d.curtain, d.products, d.polls, d.quizzes,
    d.slides.map(s => [s.id, s.productId])
  ]);
  const selectable = context(deck) === context(next) && incoming.size === next.slides.length;
  async function selectedFile(skipped: Set<string>) {
    if (!skipped.size) return file;
    const partial = { ...next, slides: next.slides.map(s => skipped.has(s.id) ? byId.get(s.id) : s) };
    const json = JSON.stringify(partial);
    const subset = new JSZip();
    subset.file("deck.json", json);
    let mediaCount = 0;
    for (const name of Object.keys(zip.files)) {
      if (name.startsWith("media/") && !zip.files[name].dir && json.includes(name)) {
        subset.file(name, zip.files[name].async("uint8array"));
        mediaCount++;
      }
    }
    subset.file("manifest.json", JSON.stringify({ ...manifest, mediaCount }));
    return new File([await subset.generateAsync({ type: "blob" })], file.name, { type: "application/zip" });
  }
  return { manifest, changes, removed, selectable, selectedFile };
}

export function PackageReview({ file, deckId, deck, version, headers, dirty, close, updated }: Props) {
  const navigate = useNavigate();
  const [info, setInfo] = useState<Awaited<ReturnType<typeof review>>>();
  const [skipped, setSkipped] = useState(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    review(file, deck).then(data => { if (active) setInfo(data); })
      .catch(() => { if (active) setError("Не удалось сравнить пакет. Проверьте файл или откройте его как копию."); });
    return () => { active = false; };
  }, [file, deck]);
  const compatible = info && info.manifest.sourceDeckId === deckId && info.manifest.sourceVersion === version;

  async function submit(copy: boolean) {
    if (busy || dirty || (!copy && !compatible)) return;
    setBusy(true);
    setError("");
    try {
      const input = copy ? file : await info!.selectedFile(skipped);
      const result = await importPackageFile(input, { targetDeckId: copy ? undefined : deckId, authHeaders: headers });
      if (copy) {
        close();
        navigate("/studio/" + encodeURIComponent(result.deck.id));
      } else updated();
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }

  return <EditorDialog title="Обновление из пакета" close={close} busy={busy} footer={<>
    <button className="le-button" disabled={busy || dirty} onClick={() => submit(true)}>Открыть копию пакета</button>
    <button className="le-button le-play" disabled={busy || dirty || !compatible ||
      (info?.selectable && info.changes.length === skipped.size)} onClick={() => submit(false)}>
      {busy ? "Загрузка…" : "Применить изменения"}
    </button>
  </>}>
    {error && <p role="alert">{error}</p>}
    {dirty && <p role="alert">Сначала сохраните правки в Studio и заново откройте пакет.</p>}
    {!info && !error && <p>Сравниваем слайды…</p>}
    {info && !compatible && <p role="alert">Пакет не соответствует открытой версии {version}. Его можно открыть как отдельную копию.</p>}
    {info && compatible && <>
      <p>Версия {version} останется в истории. Изменения будут видны всем участникам, включая зрителей текущего эфира.</p>
      {!info.selectable && <p className="le-hint">Порядок слайдов, разделы или настройки изменились. Пакет применяется целиком.</p>}
      {info.selectable && !info.changes.length && <p>Слайды совпадают с версией в Studio.</p>}
      <div className="le-revisions">
        {info.changes.map(item => <label key={item.number}>
          <input type="checkbox" checked={!skipped.has(item.id)} disabled={!info.selectable || busy}
            onChange={() => setSkipped(prev => {
              const next = new Set(prev);
              if (!next.delete(item.id)) next.add(item.id);
              return next;
            })}/>
          <span><strong>{item.number}. {item.title}</strong><small>{item.label}</small></span>
        </label>)}
        {info.removed.map(item => <p key={item.id}>Будет удалён слайд «{title(item)}»</p>)}
      </div>
    </>}
  </EditorDialog>;
}

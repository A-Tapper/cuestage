import { useLayoutEffect, useRef, useState } from "react";
import { ImagePlus, LayoutGrid, Search, Undo2 } from "lucide-react";
import { ORIGINAL_LAYOUTS, getOriginalLayout, type DesignId, type DesignLayout, type Slide } from "@annual/shared";
import { HandoffSlide } from "../handoff/HandoffSlide";
import { getOriginalSlots } from "../handoff/originals";
import { EditorDialog } from "./EditorDialog";
import { checkImage } from "./images";
import "./original-picker.css";

type Original = (typeof ORIGINAL_LAYOUTS)[number];
type Values = Record<string, string>;

export const originalFor = getOriginalLayout;

export function activeOriginal(slide: Slide) {
  if (slide.layout !== "hero" || slide.data.quizCorrectIndex !== undefined) return;
  const original = originalFor(slide.designLayout);
  return original?.packId === slide.design ? original : undefined;
}

export function originalValues(values: Values | undefined, key: string, value?: string) {
  const next = { ...values };
  if (value === undefined) delete next[key];
  else next[key] = value;
  return Object.keys(next).length ? next : undefined;
}

function Sample({item, title, values}: {item: Original; title?: string; values?: Values}) {
  const headline = title ?? getOriginalSlots(item.id).find(slot => slot.key === "title")?.value ?? item.name;
  return <div className="op-sample" aria-hidden="true">
    <HandoffSlide design={item.packId} staticFrame stepIndex={0} slide={{
      layout:"hero", id:"sample", design:item.packId, designLayout:item.id as DesignLayout,
      productId:null, speakerNotes:"",
      data:{headline, lead:"", badge:"", highlights:[], templateValues:values},
    }} />
  </div>;
}

export function OriginalPicker({design, slide, title, choose}: {
  design: DesignId;
  slide: Slide;
  title: string;
  choose: (id: DesignLayout) => void;
}) {
  const items = ORIGINAL_LAYOUTS.filter(item => item.packId === design);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [group, setGroup] = useState("");
  const [selected, setSelected] = useState<Original>();
  const current = activeOriginal(slide);
  const previous = useRef<string | undefined>(undefined);
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open && !selected && previous.current) {
      const target = Array.from(grid.current?.querySelectorAll("button") ?? [])
        .find(button => button.dataset.original === previous.current);
      target?.scrollIntoView({block:"center"});
      target?.focus({preventScroll:true});
      previous.current = undefined;
    }
  }, [open, selected]);
  const groups = [...new Set(items.map(item => item.group))];
  const terms = search.trim().toLocaleLowerCase("ru").split(/\s+/);
  const matches = items.filter(item => {
    if (group && item.group !== group) return false;
    const text = [item.name, item.id, item.group, item.description, item.visual, ...item.fields].join(" ").toLocaleLowerCase("ru");
    return terms.every(term => text.includes(term));
  });
  const close = () => { previous.current = undefined; setOpen(false); setSelected(undefined); };
  if (!items.length) return null;
  return <section className="op-entry">
    <button type="button" onClick={() => setOpen(true)}>
      <LayoutGrid size={18} />Все оригиналы <span>{items.length}</span>
    </button>
    {current && <p>{current.id} · {current.name}</p>}
    {open && <EditorDialog title={selected ? selected.name : "Оригинальные макеты"} close={close}
      footer={selected && <>
        <button className="le-button" onClick={() => { previous.current = selected.id; setSelected(undefined); }}>Назад</button>
        <button className="le-button le-play" onClick={() => { choose(selected.id as DesignLayout); close(); }}>
          Выбрать макет
        </button>
      </>}>
      {selected ? <div className="op-detail">
        <Sample item={selected} title={title}
          values={current?.id === selected.id && slide.layout === "hero" ? slide.data.templateValues : undefined} />
        <small>{selected.id} · {selected.group}</small>
        <p>{selected.description}</p>
        {selected.avoid && <p><b>Когда лучше выбрать другой макет</b><br/>{selected.avoid}</p>}
        <p className="op-hint">{getOriginalSlots(selected.id).some(slot => slot.key === "title")
          ? "Заголовок сохранится." : "Заголовок останется только в навигации."} Остальные поля можно изменить после выбора макета. Текст и тезисы обычного слайда останутся доступны при возврате к простому макету.</p>
      </div> : <div className="op-library">
        <div className="op-filter">
          <label><Search size={17} /><input type="search" aria-label="Поиск макетов" placeholder="Название, код или задача"
            value={search} onChange={event => setSearch(event.target.value)} /></label>
          <select aria-label="Группа макетов" value={group} onChange={event => setGroup(event.target.value)}>
            <option value="">Все группы</option>
            {groups.map(name => <option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="op-grid" ref={grid}>
          {matches.map(item => <button key={item.id} data-original={item.id} type="button" title={item.description}
            aria-pressed={item.id === current?.id} onClick={() => setSelected(item)}>
            <Sample item={item} />
            <span>{item.name}</span>
            <small>{item.id} · {item.group}</small>
          </button>)}
        </div>
        {!matches.length && <p className="op-empty">Макетов не найдено. <button onClick={() => { setGroup(""); setSearch(""); }}>Сбросить фильтры</button></p>}
      </div>}
    </EditorDialog>}
  </section>;
}

function Picture({
  label,
  value,
  change,
  uploadImage,
}: {
  label: string;
  value?: string;
  change: (value: string) => void;
  uploadImage?: (file: File) => Promise<string>;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const latest = useRef(change);
  const reader = useRef<FileReader | undefined>(undefined);
  const alive = useRef(true);
  useLayoutEffect(() => { latest.current = change; });
  useLayoutEffect(() => { setError(""); }, [value]);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      reader.current?.abort();
      reader.current = undefined;
    };
  }, []);
  async function load(file: File) {
    if (!["image/jpeg","image/png","image/webp"].includes(file.type)) {
      setError("Выберите PNG, JPEG или WebP.");
      return;
    }
    if (uploadImage) {
      if (file.size > 15 * 1024 * 1024) {
        setError("Выберите PNG, JPEG или WebP меньше 15 МБ.");
        return;
      }
      setError("");
      setBusy(true);
      try {
        const url = await uploadImage(file);
        if (alive.current) latest.current(url);
      } catch (err) {
        if (alive.current) setError(err instanceof Error ? err.message : "Не удалось загрузить изображение.");
      } finally {
        if (alive.current) setBusy(false);
      }
      return;
    }
    // The project accepts at most 12,000,000 characters including the data URL header.
    const prefix = "data:" + file.type + ";base64,";
    if (prefix.length + 4 * Math.ceil(file.size / 3) > 12000000) {
      setError("Выберите PNG, JPEG или WebP меньше 9 МБ.");
      return;
    }
    setError("");
    setBusy(true);
    const request = new FileReader();
    reader.current = request;
    request.onerror = () => { setError("Не удалось прочитать файл."); setBusy(false); };
    request.onload = async () => {
      const source = String(request.result);
      try {
        await checkImage(source);
        if (request === reader.current) latest.current(source);
      } catch {
        if (request === reader.current) setError("Не удалось открыть изображение.");
      } finally {
        if (request === reader.current) setBusy(false);
      }
    };
    request.readAsDataURL(file);
  }
  return <>
    <label className="op-upload">
      {/^(data:image\/(png|jpeg|webp);base64,|\/brand\/originals\/[\w.-]+$|\/uploads\/[a-zA-Z0-9_-]+\.[a-zA-Z0-9]+$)/.test(value ?? "") ? <img alt="" src={value}/> : <ImagePlus size={18} />}
      {busy ? "Загружаем…" : value ? "Заменить изображение" : "Загрузить изображение"}
      <input type="file" aria-label={label} accept="image/png,image/jpeg,image/webp" disabled={busy}
        onChange={e => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void load(file); }} />
    </label>
    {error && <p role="alert">{error}</p>}
  </>;
}

function SlotText({label, value, numeric, title, change}: {
  label: string;
  value: string;
  numeric: boolean;
  title: boolean;
  change: (value: string) => void;
}) {
  const [error, setError] = useState("");
  useLayoutEffect(() => { setError(""); }, [value]);
  function edit(next: string) {
    if (!title && (next.length > 4000 || next.startsWith("data:"))) {
      setError(next.length > 4000
        ? "Изменение не применено. В поле помещается до 4 000 знаков."
        : "Для изображения используйте поле загрузки.");
      return;
    }
    setError("");
    change(next);
  }
  return <>
    {numeric ? <input aria-label={label} type="text" inputMode="decimal" value={value}
        onChange={event => edit(event.target.value)} />
      : <textarea className="op-text" rows={Math.max(2, Math.min(6, Math.ceil(value.length / 36)))}
          aria-label={label} value={value} onChange={event => edit(event.target.value)} />}
    {error && <p role="alert">{error}</p>}
  </>;
}

export function OriginalFields({item, title, values, change, uploadImage}: {
  item: Original;
  title: string;
  values?: Values;
  change: (key: string, value?: string) => void;
  uploadImage?: (file: File) => Promise<string>;
}) {
  const slots = getOriginalSlots(item.id);
  const hasTitle = slots.some(slot => slot.key === "title");
  const series = slots.filter(slot => slot.key.startsWith("series"));
  const points = item.id === "B43" ? 7 : 6;
  const hasSeries = series.some(slot => values?.[slot.key] !== undefined);
  const fields = hasTitle ? slots :
    [{key:"title", label:"Заголовок", type:"text", value:"", max:undefined}, ...slots];
  return <div className="op-fields">
    <div><strong>{item.name}</strong><p>{item.description}</p></div>
    {fields.map(slot => {
      const {key, label, type, max} = slot;
      const custom = values?.[key];
      const isSeries = key.startsWith("series");
      const value = key === "title" ? title : custom ?? (hasSeries && isSeries ? "" : slot.value);
      const numbers = isSeries && value.trim() ? value.trim().split(/\s+/) : [];
      const invalidNumber = numbers.some(n => !Number.isFinite(Number(n)));
      return <div className="op-field" key={key}>
        {series[0]?.key === key && <p className="op-series-help">Для нового графика заполните все ряды. Разделяйте числа пробелами, а дробную часть отделяйте точкой. Чтобы вернуть исходные линии, сбросьте все ряды.</p>}
        <div><span>{label}</span>
          {isSeries && <small data-over={hasSeries && (numbers.length !== points || invalidNumber)}>{numbers.length} / {points}</small>}
          {type !== "image" && max !== undefined && <small data-over={value.length > max}>{value.length} / {max}</small>}
          {key !== "title" && custom !== undefined && <button type="button" title="Вернуть исходное значение"
            aria-label={"Сбросить поле «" + label + "»"} onClick={() => change(key)}><Undo2 size={15}/></button>}
        </div>
        {type === "image" ? <Picture label={label} value={value} change={source => change(key, source)} uploadImage={uploadImage} />
          : <SlotText label={label} value={value} numeric={type === "number"}
              change={next => change(key, next)} title={key === "title"}/>}
        {isSeries && hasSeries && (invalidNumber || numbers.length !== points) &&
          <p role="alert">{invalidNumber ? "Проверьте числа. Дробную часть отделяйте точкой." :
            "Нужно " + points + " чисел через пробел. До заполнения всех рядов график скрыт."}</p>}
        {!hasTitle && key === "title" && <p>Только для навигации. На слайде заголовок не появится.</p>}
        {max !== undefined && value.length > max && <p role="alert">Текст может не поместиться. Сократите его до {max} знаков.</p>}
      </div>;
    })}
  </div>;
}

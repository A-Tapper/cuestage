import { ArrowRight, Check } from "lucide-react";
import { useLayoutEffect, useRef } from "react";
import { slideText } from "../design-system/slideText";
import { artworkUrl } from "./artwork";
import { Heading, size, delay, type Props, type Story } from "./HandoffParts";
import { Cover, Section } from "./HandoffHeadline";
import "./story.css";

const agenda = ["illus/inbox", "illus/prep", "illus/portrait", "illus/guides"];

// Keep one type scale across the grid. Measure after wrapping, including hard
// line breaks and the font swap in offline presentations.
function useGridFit(story: Story, design: Props["design"], stepIndex: number) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const grid = ref.current;
    if (!grid) return;
    const cells = Array.from(grid.querySelectorAll<HTMLElement>(".ho-item"));
    const titles = Array.from(grid.querySelectorAll<HTMLElement>(".ho-item-copy h3"));
    const values = Array.from(grid.querySelectorAll<HTMLElement>(".ho-item-copy strong"))
      .filter(el => !el.style.fontSize);
    const fit = () => {
      if (!grid.clientWidth) return;
      grid.style.removeProperty("--fit");
      grid.style.removeProperty("--title-fit");
      grid.style.removeProperty("--value-fit");
      if (values.length) {
        grid.setAttribute("data-measure-values", "");
        const ratio = Math.min(1, ...values.map(el => el.clientWidth / Math.max(1, el.scrollWidth)));
        grid.removeAttribute("data-measure-values");
        if (ratio < 1) grid.style.setProperty("--value-fit", String(Math.max(.65, ratio * .98)));
      }
      grid.removeAttribute("data-break-words");
      // Shrink the common heading scale only if a whole word won't fit.
      // A regular two-line title should not shrink the entire card.
      const tooWide = () => titles.some(t => !t.style.fontSize && t.scrollWidth > t.clientWidth + 1);
      for (let n = 95; n >= 55 && tooWide(); n -= 5) grid.style.setProperty("--title-fit", String(n / 100));
      if (titles.some(t => t.scrollWidth > t.clientWidth + 1)) grid.setAttribute("data-break-words", "");
      for (let n = 95; n >= 50; n -= 5) {
        if (!cells.some(c => c.scrollHeight > c.clientHeight + 1 || c.scrollWidth > c.clientWidth + 1)) break;
        grid.style.setProperty("--fit", String(n / 100));
      }
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(grid);
    document.fonts.addEventListener("loadingdone", fit);
    return () => {
      observer.disconnect();
      document.fonts.removeEventListener("loadingdone", fit);
    };
  }, [story, design, stepIndex]);
  return ref;
}

export function StorySlide({ design, slide, stepIndex, story, ordinal = 1, showAllSteps }: Props & {story: Story}) {
  const {
    items, headline, badge, lead, imageUrl, imageFit,
    spotlight, revealImagesOnFocus, revealAllAtEnd, quizCorrectIndex, footer
  } = story;
  const grid = useGridFit(story, design, stepIndex);
  const quiz = quizCorrectIndex !== undefined;
  const count = items.length;
  if (!count && !quiz) {
    if (slide.designLayout === "section" && !imageUrl) {
      return <Section story={story} design={design} ordinal={ordinal} />;
    }
    return <Cover design={design} story={story}
      poster={slide.designLayout === "poster"} statement={slide.designLayout === "statement"} />;
  }

  const hasItemImages = items.some((it) => Boolean(it.imageUrl));
  const hideUntilFocus = Boolean(revealImagesOnFocus) && hasItemImages && Boolean(spotlight);
  const isFinalAll = hideUntilFocus && revealAllAtEnd !== false && stepIndex === count + 1;

  const rows = quiz || slide.designLayout === "list" || slide.layout === "timeline" || slide.layout === "showcase" ||
    (slide.designLayout !== "tiles" && (!!imageUrl || slide.layout === "hero"));
  const lines = items.map(item => (item.title ?? "").split(/\r?\n/).map(line => line.trim()));
  const pair = !rows && !imageUrl && !hasItemImages && count === 2 && items.every(({ value, detail }) => !value && !detail) &&
    lines.every(([label, value, ...rest]) => label && label.length <= 24 && value && value.length <= 12 && !rest.length);
  const brand = design === "brand";
  const juicy = design === "juicy";
  const sideArt = imageUrl || (quiz ? artworkUrl(juicy ? "illus/rehearsal" : "spot/question") : undefined);
  const illustrated = juicy && rows && !sideArt && !hasItemImages && count <= agenda.length;
  const split = brand && rows && !quiz && !footer && !sideArt && count <= 5 && headline.length <= 48 && (lead?.length ?? 0) <= 100;
  const banner = !rows && design === "bets" && count === 5 && !sideArt;
  const dense = count > 4 || (!rows && !!imageUrl) || (!!footer && !!lead);
  const windows = juicy && !rows && !sideArt && !hasItemImages && !footer && count === 4 &&
    items.every((t, i) => !t.value && (!t.tag || t.tag === "0" + (i + 1)) && (t.title?.length ?? 0) <= 32 && (t.detail?.length ?? 0) <= 65);
  const shortTiles = !rows && !pair && !windows && !hasItemImages && items.every(t => !t.value && !t.detail && (t.title?.length ?? 0) <= 65);
  const cols = rows ? 1 : banner || count > 6 ? 4 : count === 5 ? 6 : count === 6 ? 3 : count;
  const tileHeight = windows ? 650 : shortTiles ? 450 : 560;
  const active = spotlight && !isFinalAll && stepIndex > 0 && stepIndex <= count ? stepIndex - 1 : -1;
  const reveal = quiz && typeof quizCorrectIndex === "number" && stepIndex > 0;
  const focus = rows && !quiz && !brand && active === -1 ? (juicy ? 0 : count - 1) : -1;

  return <div className={"ho-content ho-story" + (quiz ? " ho-quiz" : "") + (dense ? " ho-dense" : "") +
    (hasItemImages ? " ho-has-media" : "") + (split ? " ho-plan" : "") + (pair ? " ho-combo" : "")}>
    <Heading text={headline} badge={badge} lead={lead} large={split ? 76 : undefined} kpi={slide.layout === "kpi"} />
    <div className="ho-main">
      <div ref={grid} className={rows ? "ho-rows" : "ho-tiles"} data-banner={banner || undefined}
        data-trio={count === 3 || undefined} data-short={shortTiles || undefined}
        data-windows={windows || undefined} data-five={(!rows && count === 5 && !banner) || undefined}
        style={{ gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))",
          maxHeight: rows ? size(Math.max(1, count) * (quiz ? 174 : 160) - 20) : count <= 4 ? size(tileHeight) : undefined }}>
        {items.map((item, i) => {
          const correct = reveal && i === quizCorrectIndex;
          const tag = item.tag?.trim() || (quiz || slide.layout === "hero" || slide.layout === "showcase" ? String(i + 1) : "");
          const styles = item.textStyles;
          const metric = (key: "value" | "label" | "delta") => slide.layout === "kpi" ? `metrics.${i}.${key}` : undefined;
          const on = correct || active === i;
          const arrow = rows && brand && !quiz && !item.tag && !!tag;
          const showItemImage =
            Boolean(item.imageUrl) && (!hideUntilFocus || Boolean(showAllSteps) || active === i || isFinalAll);
          return <div key={i} style={delay(i)} data-correct={correct || undefined} data-focus={focus === i || undefined}
            className={"ho-item ho-up" + (pair ? " ho-pair" : "") + (on ? " ho-on" : active !== -1 ? " ho-dim" : "")}>
            {windows ? <div className="ho-window">
              <img src={artworkUrl(agenda[i])} alt="" />
              {item.tag?.trim() && <span data-kpi={metric("delta")} className="ho-tag" style={slideText(styles?.tag,true)}>{item.tag}</span>}
            </div> :
              arrow ? <ArrowRight className="ho-arrow" aria-hidden /> :
              tag && <span data-kpi={metric("delta")} style={slideText(styles?.tag,true)} className={tag.length > 2 ? "ho-tag ho-long-tag" : "ho-tag"}>{tag}</span>}
            {!rows && showItemImage && item.imageUrl && (
              <div className="ho-item-media ho-pop">
                <img src={item.imageUrl} alt="" style={{ objectFit: item.imageFit ?? "contain" }} />
              </div>
            )}
            {(item.value?.trim() || item.title?.trim() || item.detail?.trim()) && <div className="ho-item-copy">
              {item.value?.trim() && <strong data-kpi={metric("value")} style={slideText(styles?.value,true)}>{item.value}</strong>}
              {item.title?.trim() && <h3 data-kpi={metric("label")} style={slideText(styles?.title,true)}>{pair ? <>{lines[i][0]}<span style={{fontSize:"calc(" + Math.min(108, 1240 / lines[i][1].length) + " * var(--em))"}}>
                {lines[i][1]}</span></> : item.title}</h3>}
              {item.detail?.trim() && <p style={slideText(styles?.detail,true)}>{item.detail}</p>}
            </div>}
            {rows && showItemImage && item.imageUrl && (
              <div className="ho-item-media ho-pop">
                <img src={item.imageUrl} alt="" style={{ objectFit: item.imageFit ?? "contain" }} />
              </div>
            )}
            {illustrated && <img className="ho-row-icon" src={artworkUrl(agenda[i])} alt="" />}
            {correct && <Check aria-label="Правильный ответ" className="ho-check" strokeWidth={3} />}
          </div>;
        })}
        {pair && juicy && <div className="ho-vs ho-pop" aria-hidden>VS</div>}
      </div>
      {sideArt && <div className={"ho-side ho-pop" + (imageUrl ? " ho-user-art" : "")}>
        <img src={sideArt} alt="" style={{ objectFit: imageFit ?? "contain" }} />
      </div>}
    </div>
    {footer && <div className="ho-note ho-up">{footer}</div>}
  </div>;
}

import { artworkUrl, sampleArt } from "./artwork";
import { type CSSProperties, type ReactNode } from "react";
import { Check, ImageIcon } from "lucide-react";
import type { BentoItem, DesignId, ImageFitMode, Product, Slide } from "@annual/shared";
import { HandoffChart } from "./HandoffChart";
import { designArt } from "./coverArt";
import "./handoff.css";

type Props = {
  slide: Slide;
  design: DesignId;
  stepIndex: number;
  staticFrame?: boolean;
  product?: Product;
};

// Keep custom canvases, live sessions and embedded content in their native players.
export function usesHandoff(slide?: Slide): boolean {
  if (!slide?.design || !["juicy", "brand", "bets"].includes(slide.design)) return false;
  switch (slide.layout) {
    case "interactive":
    case "sandbox":
    case "canvas":
      return false;
    case "showcase":
      return Boolean(slide.data.imageUrl) || !(slide.data.mockupStats?.length || slide.data.mockupPoints?.length);
    default:
      return true;
  }
}

const size = (px: number) => px / 19.2 + "cqw";
const delay = (i: number) => ({ animationDelay: Math.min(0.6 + i * 0.11, 1.45) + "s" });

function Heading({ text, badge, lead, large }: {
  text: string;
  badge?: string;
  lead?: string;
  large?: number;
}) {
  const words = text.split(/(\s+)/);
  const accent = Math.max(2, words.length - (words.length > 7 ? 5 : 3));
  const titleSize = large ?? (text.length > 68 ? 60 : text.length > 45 ? 76 : 92);
  return <div className="ho-heading">
    {badge && <div className="ho-badge ho-up">{badge}</div>}
    <h2 style={{ "--title-size": size(titleSize) } as CSSProperties}>
      {words.map((word, i) => i % 2 ? word : (
        <span className={i >= accent ? "ho-word ho-accent" : "ho-word"} key={i}
          style={{ animationDelay: Math.min(.2 + i * .025, .8) + "s" }}>{word}</span>
      ))}
    </h2>
    {lead && <p className="ho-lead ho-up">{lead}</p>}
  </div>;
}

type Story = {
  headline: string;
  badge?: string;
  lead?: string;
  items: BentoItem[];
  imageUrl?: string;
  imageFit?: ImageFitMode;
  spotlight?: boolean;
  quizCorrectIndex?: number | null;
  footer?: string;
};

function coverArtwork(text: string, design: DesignId) {
  if (/защит|безопасн|антиспам|антифрод/iu.test(text)) return "3d/shields";
  if (/связ|сим-карт|мобайл|безлимит|тариф|интернет/iu.test(text)) return "3d/sim-infinity";
  return designArt[design];
}

function Cover({ story, design, statement }: {story: Story; design: DesignId; statement: boolean}) {
  const { headline, badge, lead, imageUrl, imageFit } = story;
  const brand = design === "brand";
  const hasArt = !statement || imageUrl;
  const artwork = imageUrl ? undefined : coverArtwork(headline, design);
  const maxLength = Math.max(...headline.split(/\s+/).map(word => word.length));
  const titleSize = hasArt
    ? Math.min(brand ? 100 : headline.length < 24 ? 135 : headline.length < 40 ? 112 : 86,
      1450 / Math.max(1, maxLength))
    : headline.length < 42 ? 140 : headline.length < 90 ? 102 : 76;
  return <div className={statement ? "ho-statement" : "ho-cover"}>
    {hasArt && <div data-art={artwork} className={"ho-art" + (imageUrl ? " ho-user-art" : "")}>
      <div className="ho-pop">
        <img className={imageUrl ? "" : "ho-float"} alt="" style={{ objectFit: imageFit ?? "contain" }}
          src={imageUrl || artworkUrl(artwork!)} />
      </div>
    </div>}
    {!statement && design !== "juicy" && <img className="ho-logo ho-up" src={artworkUrl("logo-yellow")} alt={sampleArt ? "CueStage" : "Т-Мобайл"} />}
    <div className="ho-cover-copy" style={{ width: hasArt ? "50%" : "83%" }}>
      <Heading text={headline} badge={badge} lead={lead} large={Math.max(46, titleSize)} />
    </div>
  </div>;
}

function StorySlide({ design, slide, stepIndex, story }: Props & {story: Story}) {
  const { items, headline, badge, lead, imageUrl, imageFit, spotlight, quizCorrectIndex, footer } = story;
  const quiz = quizCorrectIndex !== undefined;
  if (!items.length && !quiz) return <Cover design={design} story={story} statement={slide.designLayout === "statement"} />;

  // If a saved layout no longer matches its content, always preserve the text and images.
  const rows = quiz || (!!imageUrl && slide.designLayout !== "tiles") ||
    slide.designLayout === "list" || (slide.layout === "hero" && slide.designLayout !== "tiles") ||
    slide.layout === "timeline" || slide.layout === "showcase";
  // A deliberate line break separates each label from its short comparison.
  const lines = !rows && !imageUrl && !footer && slide.designLayout === "tiles" && items.length === 2 &&
    items.every(item => !item.value && !item.detail)
    ? items.map(item => item.title.split(/\r?\n/).map(line => line.trim()))
    : null;
  const pair = lines?.every(([label, value, ...rest]) =>
    label && label.length <= 24 && value && value.length <= 12 && !rest.length
  ) ? lines : null;
  const cols = rows ? 1 : items.length > 6 ? 4 : items.length > 4 ? 3 : items.length;
  const dense = items.length > 4 || (rows && items.length > 3) || (!!imageUrl && !rows);
  const active = spotlight && stepIndex > 0 && stepIndex <= items.length ? stepIndex - 1 : -1;
  const reveal = quiz && typeof quizCorrectIndex === "number" && stepIndex > 0;
  const sideArt = imageUrl || (quiz
    ? design === "juicy" ? artworkUrl("illus/rehearsal") : artworkUrl("spot/question")
    : rows && design === "juicy" && items.length < 5 ? artworkUrl("illus/prep") : undefined);

  return <div className={"ho-content ho-story" + (quiz ? " ho-quiz" : "") + (dense ? " ho-dense" : "")}>
    <Heading text={headline} badge={badge} lead={lead} />
    <div className="ho-main">
      <div className={rows ? "ho-rows" : "ho-tiles"}
        style={{ gridTemplateColumns: "repeat(" + cols + ", minmax(0, 1fr))" }}>
        {items.map((item, i) => {
          const correct = reveal && i === quizCorrectIndex;
          const tag = item.tag || String(i + 1);
          return <div key={i} style={delay(i)} data-correct={correct || undefined}
            className={"ho-item ho-up" + (pair ? " ho-pair" : "") + (correct || active === i ? " ho-on" : active !== -1 ? " ho-dim" : "")}>
            <span className={tag.length > 2 ? "ho-tag ho-long-tag" : "ho-tag"}>{tag}</span>
            <div className="ho-item-copy">
              {item.value && <strong>{item.value}</strong>}
              <h3 style={item.title.length > 55 ? {fontSize: size(dense ? 29 : 34)} : undefined}>
                {pair ? <>{pair[i][0]}<span>{pair[i][1]}</span></> : item.title}
              </h3>
              {item.detail && <p>{item.detail}</p>}
            </div>
            {correct && <Check aria-label="Правильный ответ" className="ho-check" strokeWidth={3} />}
          </div>;
        })}
      </div>
      {sideArt && <div className={"ho-side ho-pop" + (imageUrl ? " ho-user-art" : "")}>
        <img src={sideArt} alt="" style={{ objectFit: imageFit ?? "contain" }} />
      </div>}
    </div>
    {footer && <div className="ho-note ho-up">{footer}</div>}
  </div>;
}

function content(props: Props): ReactNode {
  const { slide, design, stepIndex, product } = props;
  const badge = product && product.code + " · " + product.name;
  const story = (data: Story) => <StorySlide {...props} story={data} />;
  switch (slide.layout) {
    case "hero": {
      const d = slide.data;
      const quiz = d.quizCorrectIndex !== undefined;
      const items = d.highlights.filter(t => quiz || t.trim()).map((title, i) => ({
        title: quiz ? title.replace(new RegExp("^" + (i + 1) + "\\.\\s+"), "") : title, detail: ""
      }));
      return story({ ...d, badge: d.badge || badge, items, spotlight: !quiz && d.progressiveSteps });
    }
    case "bento":
      return story({ ...slide.data, badge, lead: slide.data.subtitle, spotlight: slide.data.spotlightSteps !== false });
    case "anchor": {
      const d = slide.data;
      const shortCaption = d.subtext && d.subtext.length <= 105 && !d.subtext.includes("\n");
      const length = Math.max(1, d.bigValue.length);
      const valueSize = Math.min(design === "brand" ? 370 : 300, (design === "juicy" ? 1540 : 2120) / length);
      return <div className="ho-metric">
        {design === "juicy" && <div className="ho-art">
          <div className="ho-pop"><img src={artworkUrl("illus/fogger-tamed")} alt="" /></div>
        </div>}
        <div className="ho-metric-copy">
          <Heading text={d.headline} badge={d.eyebrow || badge}
            large={design === "juicy" && d.headline.length > 30 ? 78 : undefined} />
          <div className="ho-value ho-up" style={{fontSize: size(valueSize)}}>{d.bigValue || "—"}</div>
          {d.subtext && <p className="ho-lead ho-up" data-short={shortCaption || undefined}>{d.subtext}</p>}
        </div>
      </div>;
    }
    case "chart":
      return <div className="ho-content ho-data">
        <Heading text={slide.data.headline} badge={badge} lead={slide.data.subtitle} />
        <HandoffChart data={slide.data} />
      </div>;
    case "media": {
      const d = slide.data;
      const focus = d.focusPoints?.[stepIndex - 1];
      return <div className="ho-content ho-media">
        <Heading text={d.headline} badge={d.tag ?? badge} />
        <div className="ho-photo ho-pop">
          {d.imageUrl ? <img src={d.imageUrl} alt={d.headline} style={{
            objectFit: d.imageFit ?? "contain",
            transformOrigin: focus ? focus.x + "% " + focus.y + "%" : "center",
            transform: "scale(" + (focus?.scale ?? 1) + ")"
          }} /> : <ImageIcon aria-label="Нет изображения" />}
        </div>
        {(focus || d.caption) && <p className="ho-caption ho-up">
          {focus ? [focus.label, focus.caption].filter(Boolean).join(" · ") : d.caption}
        </p>}
      </div>;
    }
    case "chapter":
      return <Cover design={design} statement={!slide.data.imageUrl}
        story={{ ...slide.data, badge: slide.data.statusLabel || badge, headline: product?.name || slide.data.milestone,
          lead: product ? slide.data.milestone : undefined, items: [] }} />;
    case "quote":
      return <Cover design={design} statement story={{ headline: slide.data.quote, badge: slide.data.eyebrow,
        lead: [slide.data.author, slide.data.role, slide.data.company].filter(Boolean).join(" · "),
        imageUrl: slide.data.avatarUrl, imageFit: slide.data.imageFit, items: [] }} />;
    case "timeline":
      return story({ headline: slide.data.headline, badge, spotlight: slide.data.progressiveSteps,
        items: slide.data.items.map(t => ({ ...t, tag: t.quarter + (t.done ? " ✓" : "") })) });
    case "summary":
      return story({ ...slide.data, lead: slide.data.subtitle, footer: slide.data.closingNote,
        items: slide.data.goals.map(t => ({ ...t, tag: t.quarter })) });
    case "showcase":
      return story({ ...slide.data, badge, spotlight: slide.data.progressiveSteps, footer: slide.data.impact,
        items: slide.data.features.filter(t => t.trim()).map(title => ({title, detail: ""})) });
    case "columns":
      return story({ ...slide.data, badge, lead: slide.data.subtitle, spotlight: slide.data.spotlightSteps,
        items: slide.data.columns.map(c => ({title: c.title, value: c.metric, tag: c.badge,
          detail: [...c.points, c.accentTag].filter(Boolean).join("\n") })) });
    case "kpi":
      return story({ headline: slide.data.headline, badge, lead: slide.data.summaryText,
        items: slide.data.metrics.map(m => ({ title: m.label, value: m.value, tag: m.delta, detail: "" })),
        footer: slide.data.quarters?.map(q => q.label + " " + q.value + "%").join("     ·     ") });
    case "gallery":
      return <div className="ho-content ho-media">
        <Heading text={slide.data.headline} badge={badge} lead={slide.data.subtitle} />
        <div className="ho-main">{slide.data.items.map((item, i) => (
          <figure key={i} style={delay(i)} className={"ho-up" +
            (slide.data.spotlightSteps && stepIndex > 0 && stepIndex <= slide.data.items.length && stepIndex !== i + 1 ? " ho-dim" : "")}>
            <div className="ho-photo">{item.url ? <img src={item.url} alt="" style={{objectFit: item.fit ?? "contain"}} /> : <ImageIcon aria-label="Нет изображения" />}</div>
            <figcaption>{[item.tag, item.caption].filter(Boolean).join(" · ")}</figcaption>
          </figure>))}</div>
      </div>;
    case "funnel":
      return <div className="ho-content ho-data">
        <Heading text={slide.data.headline} badge={badge} lead={slide.data.subtitle} />
        <div className="ho-funnel">{slide.data.stages.map((s, i) => (
          <div key={i} style={delay(i)} className={"ho-step ho-up" +
            (slide.data.progressiveSteps !== false && stepIndex > 0 && stepIndex <= slide.data.stages.length && stepIndex !== i + 1 ? " ho-dim" : "")}>
            <i style={{width: Math.max(0, Math.min(100, s.percent)) + "%"}} />
            <b>{s.label}</b><span>{[s.conversion, s.note].filter(Boolean).join(" · ")}</span><b>{s.value}</b>
          </div>))}</div>
      </div>;
    case "comparison": {
      const d = slide.data;
      const show = d.displayMode !== "toggle" || stepIndex > 0;
      return <div className="ho-content ho-data">
        <Heading text={d.headline} badge={badge} />
        <table className="ho-table ho-up">
          <thead><tr><th /><th>{d.beforeTitle}</th><th>{show && d.afterTitle}</th><th /></tr></thead>
          <tbody>{d.rows.map((row, i) => <tr key={i}><th>{row.metric}</th><td>{row.before}</td>
            <td>{show && row.after}</td><td>{show && row.delta}</td></tr>)}</tbody>
        </table>
      </div>;
    }
  }
}

export function HandoffSlide(props: Props) {
  return <div className="ho-frame" data-static={props.staticFrame || undefined}>
    <div className={"ho-slide ho-" + props.design} data-layout={props.slide.layout}>{content(props)}</div>
  </div>;
}

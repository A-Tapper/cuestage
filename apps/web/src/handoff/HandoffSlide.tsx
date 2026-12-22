import "./handoff.css";
import { type ReactNode } from "react";
import { ImageIcon } from "lucide-react";
import { OriginalSlide } from "./OriginalSlide";
import { getOriginalLayout, type Slide } from "@annual/shared";
import { Heading, delay, type Props, type Story } from "./HandoffParts";
import { Cover, Metric } from "./HandoffHeadline";
import { StorySlide } from "./HandoffStory";
import { SlideBoundary } from "../slides/SlideBoundary";
import { HandoffChart } from "./HandoffChart";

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

function content(props: Props): ReactNode {
  const { slide, design, stepIndex, product } = props;
  const badge = product?.name?.trim() ? product.code + " · " + product.name : undefined;
  const story = (data: Story) => <StorySlide {...props} story={data} />;
  switch (slide.layout) {
    case "hero": {
      const d = slide.data;
      const quiz = d.quizCorrectIndex !== undefined;
      const items = d.highlights.filter(t => quiz || t.trim()).map((title, i) => ({
        title: quiz ? title.replace(new RegExp("^" + (i + 1) + "\\.\\s+"), "") : title, detail: ""
      }));
      return story({ ...d, badge: d.badge, items, spotlight: !quiz && d.progressiveSteps });
    }
    case "bento":
      return story({
        ...slide.data,
        badge,
        lead: slide.data.subtitle,
        spotlight: slide.data.spotlightSteps !== false,
        revealImagesOnFocus: slide.data.revealImagesOnFocus,
        revealAllAtEnd: slide.data.revealAllAtEnd
      });
    case "anchor":
      return <Metric slide={slide} design={design} />;
    case "chart":
      return <div className="ho-content ho-data">
        <Heading text={slide.data.headline} badge={badge} lead={slide.data.subtitle} />
        <HandoffChart data={slide.data} />
      </div>;
    case "media": {
      const d = slide.data;
      const focus = d.focusPoints?.[stepIndex - 1];
      return <div className="ho-content ho-media">
        <Heading text={d.headline} badge={d.tag} />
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
    case "chapter": {
      const headline = slide.data.headline ?? product?.name ?? "";
      const lead = slide.data.milestone?.trim() === headline.trim() ? undefined : slide.data.milestone;
      return <Cover design={design} statement={!slide.data.imageUrl}
        story={{ ...slide.data, badge: slide.data.statusLabel, headline, lead, items: [] }} />;
    }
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
        items: slide.data.metrics.map(m => ({ title: m.label, value: m.value, tag: m.delta, detail: "", textStyles: m.textStyles })),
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
  return <SlideBoundary slide={props.slide}><Handoff {...props} /></SlideBoundary>;
}

function Handoff(props: Props) {
  if (props.slide.layout === "hero" && props.slide.data.quizCorrectIndex === undefined &&
      getOriginalLayout(props.slide.designLayout)?.packId === props.design) return <OriginalSlide {...props} />;
  return <div className="ho-frame" data-static={props.staticFrame || undefined}>
    <div className={"ho-slide ho-" + props.design} data-layout={props.slide.layout}>{content(props)}</div>
  </div>;
}

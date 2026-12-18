import { useLayoutEffect, useRef } from "react";
import type { DesignId, Slide } from "@annual/shared";
import { artworkUrl, sampleArt } from "./artwork";
import { designArt } from "./coverArt";
import { Heading, size, type Story } from "./HandoffParts";
import "./headline.css";

function coverArtwork(text: string, design: DesignId) {
  if (/связ|сим-карт|мобайл|безлимит|тариф|интернет/iu.test(text)) return "3d/sim-infinity";
  return designArt[design];
}

// Work in the slide's own coordinates. A transform on the preview can be
// several orders of magnitude smaller than the exported frame.
function useCopyFit(title: string, badge?: string, lead?: string, value?: string) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const copy = ref.current;
    if (!copy) return;
    function fit() {
      if (!copy?.clientHeight) return;
      copy.style.removeProperty("--copy-scale");
      const blocks = Array.from(copy.children).filter(child => getComputedStyle(child).position !== "absolute");
      const unbroken = Array.from(copy.querySelectorAll(".ho-value, .ho-phrase"));
      const gap = parseFloat(getComputedStyle(copy).rowGap) || 0;
      for (let n = 0; n < 12; n++) {
        const height = blocks.reduce((sum, child) => {
          const style = getComputedStyle(child);
          return sum + child.clientHeight + parseFloat(style.marginTop) + parseFloat(style.marginBottom);
        }, gap * (blocks.length - 1));
        if (height <= copy.clientHeight + 1 && unbroken.every(el => el.scrollWidth <= el.clientWidth + 1)) break;
        copy.style.setProperty("--copy-scale", String(.9 ** (n + 1)));
      }
    }
    const observer = new ResizeObserver(fit);
    observer.observe(copy);
    let active = true;
    fit();
    document.fonts.ready.then(() => { if (active) fit(); });
    return () => { active = false; observer.disconnect(); };
  }, [title, badge, lead, value]);
  return ref;
}

function Art({ artwork, imageUrl, imageFit }: Pick<Story, "imageUrl" | "imageFit"> & { artwork: string }) {
  return <div className={"ho-art" + (imageUrl ? " ho-user-art" : "")} data-art={imageUrl ? undefined : artwork}>
    <div className="ho-pop">
      <img className={imageUrl ? "" : "ho-float"} alt="" style={{ objectFit: imageFit ?? "contain" }}
        src={imageUrl || artworkUrl(artwork)} />
    </div>
  </div>;
}

function Ribbon({ text }: { text: string }) {
  const phrase = (text.replace(/\s+/g, " ") + " ✦ ").repeat(Math.ceil(110 / (text.length + 3)));
  return <div className="ho-ribbon ho-up" aria-hidden="true">
    <span>{phrase}</span><span>{phrase}</span>
  </div>;
}

// J01 and Big Bets emphasise the second phrase. Keep short phrases together,
// and leave longer titles and explicit line breaks to normal text flow.
function posterHeading(text: string) {
  if (text.length > 36 || text.includes("\n")) return text;
  const words = text.trim().split(/\s+/);
  const split = Math.max(1, words.length - (words.length > 4 ? 3 : 2));
  const first = words.slice(0, split).join(" ");
  const second = words.slice(split).join(" ");
  if (!second || first.length > 18 || second.length > 16 || words[split - 1].length <= 2) return text;
  return first + "\n" + second;
}

function Poster({ story, design }: { story: Story; design: DesignId }) {
  const { headline, badge, lead, imageUrl, imageFit } = story;
  const juicy = design === "juicy";
  const brand = design === "brand";
  const ribbon = juicy && (badge?.trim() || lead?.trim());
  const copy = useCopyFit(headline, badge, lead);
  const longest = Math.max(1, ...headline.split(/\s+/).map(word => word.length));
  const titleSize = juicy ? Math.min(110, 1070 / longest) : Math.min(brand ? 100 : 108, 1410 / longest);

  return <div className="ho-cover ho-poster">
    <div className={"ho-art" + (imageUrl ? " ho-user-art" : "")}>
      <div className="ho-pop">
        <img alt="" src={imageUrl || artworkUrl(juicy ? "illus/hunter" : "pattern")}
          style={{ objectFit: imageUrl ? imageFit ?? "contain" : juicy ? "contain" : "cover" }} />
      </div>
    </div>
    {!juicy && <img className="ho-logo ho-up" src={artworkUrl("logo-violet")} alt={sampleArt ? "CueStage" : "Т-Мобайл"} />}
    <div className="ho-cover-copy" ref={copy}>
      <Heading text={brand ? headline : posterHeading(headline)} lead={lead} badge={juicy ? badge : undefined} large={titleSize} />
    </div>
    {!juicy && badge && <div className="ho-badge ho-up">{badge}</div>}
    {ribbon && <Ribbon text={ribbon} />}
  </div>;
}

type CoverProps = { story: Story; design: DesignId; statement: boolean; poster?: boolean };

export function Cover(props: CoverProps) {
  return props.poster ? <Poster {...props} /> : <Title {...props} />;
}

function Title({ story, design, statement }: CoverProps) {
  const { headline, badge, lead, imageUrl, imageFit } = story;
  const brand = design === "brand";
  const single = !statement && design === "bets" && !imageUrl;
  const hasArt = !statement || !!imageUrl;
  const ribbon = !statement && !brand && !single && (badge?.trim() || lead?.trim());
  const maxSize = brand ? 100 : statement ? 128 : design === "juicy" ? 150 : 136;
  const length = Math.max(1, ...headline.split(/\s+/).map(word => word.length));
  const width = !hasArt ? 1600 : brand ? 880 : 970;
  const titleSize = Math.min(maxSize, width / (length * (brand || statement ? .57 : .68)),
    Math.sqrt(width * (hasArt ? 735 : 920) / Math.max(1, headline.length)));
  const copy = useCopyFit(headline, badge, lead);

  return <div className={statement ? "ho-statement" : "ho-cover"}>
    {hasArt && <Art artwork={coverArtwork(headline, design)} imageUrl={imageUrl} imageFit={imageFit} />}
    {!statement && (brand || single) &&
      <img className="ho-logo ho-up" src={artworkUrl("logo-yellow")} alt={sampleArt ? "CueStage" : "Т-Мобайл"} />}
    <div className="ho-cover-copy" ref={copy}>
      <Heading text={headline} badge={single ? undefined : badge} lead={lead} large={titleSize} />
    </div>
    {single && badge && <div className="ho-badge ho-up">{badge}</div>}
    {ribbon && <Ribbon text={ribbon} />}
  </div>;
}

export function Metric({ slide, design, badge }: {
  slide: Extract<Slide, { layout: "anchor" }>; design: DesignId; badge?: string;
}) {
  const { headline, bigValue, eyebrow, subtext } = slide.data;
  const copy = useCopyFit(headline, eyebrow || badge, subtext, bigValue);
  const brand = design === "brand";
  const bets = design === "bets";
  const sticker = bets && subtext && subtext.length <= 18 && !subtext.includes("\n");
  const value = bigValue.trim() || "—";
  const parts = brand ? value.match(/^(.+?)([%‰])$/) : bets && value.match(/^([+−-]?\d+(?:[.,]\d+)?)(\s+.+|[%‰])$/);
  const length = parts ? parts[1].length + parts[2].length * .55 : value.length;
  const valueSize = Math.min(brand ? 420 : 300, (bets || brand ? 1880 : 1580) / length);
  const titleSize = bets ? 64 : 84;
  const result = <>
    <div className="ho-value ho-up" style={{ fontSize: `calc(${size(valueSize)} * var(--copy-scale, 1))` }}>
      {parts ? <>{parts[1]}<span>{parts[2]}</span></> : value}
    </div>
    {subtext && <p className={sticker ? "ho-sticker ho-pop" : "ho-lead ho-up"}>{subtext}</p>}
  </>;
  return <div className="ho-metric">
    {design === "juicy" && <Art artwork="illus/day" />}
    <div className="ho-metric-copy" ref={copy}>
      <Heading text={headline} badge={eyebrow || badge} large={titleSize} />
      {brand ? <div className="ho-metric-result">{result}</div> : result}
    </div>
  </div>;
}

export function Section({ story, design, ordinal }: { story: Story; design: DesignId; ordinal: number }) {
  const { headline, lead, badge } = story;
  const number = String(ordinal).padStart(2, "0");
  const juicy = design === "juicy";
  const brand = design === "brand";
  const label = brand ? [`Раздел ${number}`, badge].filter(Boolean).join(" · ") :
    badge || (juicy ? `Часть ${ordinal}` : "Раздел");
  const copy = useCopyFit(headline, label, lead);
  const longest = Math.max(1, ...headline.split(/\s+/).map(word => word.length));
  const titleSize = Math.min(brand ? 100 : 108, (brand ? 2490 : juicy ? 1430 : 1880) / longest);
  const ribbon = lead?.trim() || headline.trim();

  return <div className="ho-section">
    {brand ? <img src={artworkUrl("pattern-light")} className="ho-section-pattern ho-up" alt="" /> :
      <div className="ho-section-number ho-up" style={{ fontSize: size((juicy ? 1280 : 600) / number.length) }}>
        {number}
      </div>}
    <div className="ho-section-copy" ref={copy}>
      <Heading text={headline} lead={lead} badge={label} large={titleSize} />
    </div>
    {juicy && ribbon && <Ribbon text={ribbon} />}
  </div>;
}

import type { PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import { StageCanvas } from "../design-system/StageCanvas";
import { SlideRenderer } from "../slides/SlideRenderer";
import { QaStageOverlay } from "./modules/qa/QaStageOverlay";
import { ReactionsOverlay } from "./modules/reactions/ReactionsOverlay";
import "./show.css";

import { artworkUrl } from "../handoff/artwork";
import { audienceLink, needsLocalViewer } from "./audienceLink";

export function ShowScreen({deck,snapshot,safe}: {
  deck:PublicPresentationConfig; snapshot:PresentationSnapshot; safe:boolean;
}) {
  const {interactive, curtainOpen, curtainEffect} = snapshot;
  const featured = interactive.qa.find(q => q.id === interactive.featuredQaId && !q.hidden);
  const url = audienceLink(deck);
  const title = deck.curtain.title || deck.title;
  const slide = <StageCanvas deck={deck} snapshot={snapshot} enableCurtain={false} showZoomSafe={safe}
    qaOverlay={<>
      {!curtainOpen && <section className="show-welcome" data-effect={curtainEffect}>
        <div>
          {deck.curtain.badge && <span>{deck.curtain.badge}</span>}
          <h1 style={{fontSize:title.length > 95 ? 48 : title.length > 52 ? 62 : 81}}>{title}</h1>
          {deck.curtain.subtitle && <p>{deck.curtain.subtitle}</p>}
        </div>
        {needsLocalViewer(url) ? <img className="show-demo-art" alt="" src={artworkUrl("illus/rehearsal")}/> :
        <aside>
          <h2>Войти в зал</h2>
          <QRCodeSVG value={url} size={275} level="M" fgColor="#211d31" title="Войти с телефона"/>
          <small>{url.replace(/^https?:\/\//, "")}</small>
        </aside>}
      </section>}
      <ReactionsOverlay/>
    </>}>
      <SlideRenderer deck={deck} snapshot={snapshot}/>
  </StageCanvas>;
  return <>
    <div className="show-slide">{slide}</div>
    <QaStageOverlay question={featured} products={deck.products}/>
  </>;
}

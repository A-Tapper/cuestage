import type { PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import { PlaybackStage } from "../design-system/PlaybackStage";
import { SlideRenderer } from "../slides/SlideRenderer";
import { usePresentationStore } from "../store/presentationStore";
import { QaStageOverlay } from "./modules/qa/QaStageOverlay";
import { QuestionScreen, QuestionTicker } from "./modules/qa/QuestionScreen";
import { ReactionsOverlay } from "./modules/reactions/ReactionsOverlay";
import "./show.css";

import { artworkUrl } from "../handoff/artwork";
import { audienceLink, needsLocalViewer } from "./audienceLink";

export function ShowScreen({deck,snapshot,safe}: {
  deck:PublicPresentationConfig; snapshot:PresentationSnapshot; safe:boolean;
}) {
  const {interactive, curtainOpen, curtainEffect, blackout, qrOverlayOpen} = snapshot;
  const laser = usePresentationStore(s => s.laser);
  const featured = interactive.qa.find(q => q.id === interactive.featuredQaId && !q.hidden);
  const board = curtainOpen && interactive.qaScreenOpen && !blackout;
  const url = audienceLink(deck);
  const title = deck.curtain.title || deck.title;
  const slide = <PlaybackStage deck={deck} snapshot={snapshot} enableCurtain={false} showZoomSafe={safe}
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
      {curtainOpen && qrOverlayOpen && !needsLocalViewer(url) && !blackout && (
        <aside className="show-qr-float" aria-label="QR-код для входа зрителей">
          <QRCodeSVG value={url} size={190} level="M" fgColor="#211d31" title="Войти по QR-коду"/>
          <strong>Войти в зал</strong>
          <small>{url.replace(/^https?:\/\//, "")}</small>
        </aside>
      )}
      {laser?.active && !blackout && (
        <div
          className="show-laser"
          aria-hidden="true"
          style={{ left: `${laser.x * 100}%`, top: `${laser.y * 100}%` }}
        />
      )}
      {blackout && (
        <div className="show-blackout" role="status" aria-label="Пауза показа">
          <span>Пауза</span>
        </div>
      )}
    </>}>
      <SlideRenderer deck={deck} snapshot={snapshot}/>
  </PlaybackStage>;
  return <>
    <div className="show-slide"><div className="show-frame">
      {board ? <QuestionScreen questions={interactive.qa} selected={featured}/> : slide}
      {!blackout && interactive.reactionsEnabled &&
        <ReactionsOverlay qr={!board && !!qrOverlayOpen && !needsLocalViewer(url)}/>}
      <QuestionTicker key={snapshot.activeDeckId} questions={interactive.qa}
        enabled={curtainOpen && !blackout && interactive.qaTickerEnabled !== false}/>
    </div></div>
    {!board && !blackout && curtainOpen && <QaStageOverlay question={featured} products={deck.products}/>}
  </>;
}

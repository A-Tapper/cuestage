import type { PresentationSnapshot, PublicPresentationConfig } from "@annual/shared";
import { QRCodeSVG } from "qrcode.react";
import { PlaybackStage } from "../design-system/PlaybackStage";
import { WinterArt } from "../winter/WinterArt";
import { StageCurtain } from "../design-system/StageCurtain";
import { SlideRenderer } from "../slides/SlideRenderer";
import { usePresentationStore } from "../store/presentationStore";
import { QaStageOverlay } from "./modules/qa/QaStageOverlay";
import { QuestionScreen, QuestionTicker } from "./modules/qa/QuestionScreen";
import { ReactionsOverlay } from "./modules/reactions/ReactionsOverlay";
import "./show.css";

import { artworkUrl } from "../handoff/artwork";
import { audienceLink, needsLocalViewer } from "./audienceLink";

export function ShowScreen({deck,snapshot,safe,videoAudio = true}: {
  videoAudio?: boolean;
  deck:PublicPresentationConfig; snapshot:PresentationSnapshot; safe:boolean;
}) {
  const {interactive, curtainOpen, curtainEffect, blackout, qrOverlayOpen} = snapshot;
  const laser = usePresentationStore(s => s.laser);
  const featured = interactive.qa.find(q => q.id === interactive.featuredQaId && !q.hidden);
  const board = curtainOpen && interactive.qaScreenOpen && !blackout;
  const winter = curtainOpen && !blackout && !board ? snapshot.winter : undefined;
  const scene = winter && winter.scene !== "off" ? winter.scene : null;
  const url = audienceLink(deck);
  const title = deck.curtain.title || deck.title;
  const slide = <PlaybackStage deck={deck} snapshot={snapshot} enableCurtain={false} showZoomSafe={safe}
    videoMode={!curtainOpen || blackout || scene ? "still" : videoAudio ? "output" : "monitor"}
    qaOverlay={<>
      {(scene || winter?.snow) && <div style={{position:"absolute",inset:0,zIndex:25,pointerEvents:scene?"auto":"none"}}>
        <WinterArt key={`${scene}:${winter?.round}`} scene={scene ?? "snow"} count={winter?.count ?? 0} round={winter?.round}/>
      </div>}
      <StageCurtain curtain={{...deck.curtain, title}} open={curtainOpen} effect={curtainEffect}>
        {needsLocalViewer(url) ? <img className="show-demo-art" alt="" src={artworkUrl("illus/rehearsal")}/> :
        <aside>
          <h2>Войти в зал</h2>
          <QRCodeSVG value={url} size={275} level="M" fgColor="#211d31" title="Войти с телефона"/>
          <small>{url.replace(/^https?:\/\//, "")}</small>
        </aside>}
      </StageCurtain>
      {curtainOpen && qrOverlayOpen && !needsLocalViewer(url) && !blackout && (
        <aside className="show-qr-float" aria-label="QR-код для входа зрителей">
          <QRCodeSVG value={url} size={190} level="M" fgColor="#211d31" title="Войти по QR-коду"/>
          <strong>Войти в зал</strong>
          <small>{url.replace(/^https?:\/\//, "")}</small>
        </aside>
      )}
      {laser?.active && !blackout && !scene && (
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
      {!scene && !blackout && interactive.reactionsEnabled &&
        <ReactionsOverlay qr={!board && !!qrOverlayOpen && !needsLocalViewer(url)}/>}
      <QuestionTicker key={snapshot.activeDeckId} questions={interactive.qa}
        enabled={!scene && curtainOpen && !blackout && interactive.qaTickerEnabled !== false}/>
    </div></div>
    {!scene && !board && !blackout && curtainOpen && <QaStageOverlay question={featured} products={deck.products}/>}
  </>;
}

import { createContext, useContext, type CSSProperties, type ReactNode } from "react";
import type { InteractiveStyle } from "@annual/shared";
import { backgroundHex, inkOn } from "../design-system/stageAppearance";

const Context = createContext<InteractiveStyle>({});
const limit = (n: number | undefined, min: number, max: number, base: number) =>
  typeof n === "number" && Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : base;
export function uploadedMedia(value?: string) {
  return typeof value === "string" && /^\/uploads\/[\w-]+\.[a-z0-9]+$/i.test(value) ? value : undefined;
}

export function ActivityBackdrop({style:s, ink, still}: {style:InteractiveStyle;ink:string;still?:boolean}) {
  const gradient = s.background === "gradient";
  const image = s.background === "image" && uploadedMedia(s.backgroundImageUrl);
  const video = s.background === "video" && uploadedMedia(s.backgroundVideoUrl);
  if (!gradient && !image && !video) return null;
  const cover = "absolute inset-0 w-full h-full object-cover pointer-events-none";
  const color = backgroundHex(s.gradientColor) || "#9677ff";
  const text = backgroundHex(s.textColor) || ink;
  const tint = inkOn(text) === "#ffffff" ? "255,255,255" : "0,0,0";
  return <>
    {gradient && <div className={cover} style={{backgroundImage:"linear-gradient(125deg,var(--st-bg) 20%,"+color+")"}}/>}
    {image && <img className={cover} alt="" src={image}/>}
    {video && <video className={cover} key={video} src={video} muted playsInline loop autoPlay={!still} preload={still?"metadata":"auto"}/>}
    {(!gradient || inkOn(color) !== ink) &&
      <div className={cover} style={{backgroundColor:"rgba("+tint+",0.56)"}}/>}
  </>;
}

export function LiveAppearance({style:s={},children}:{style?:InteractiveStyle;children:ReactNode}) {
  const card = backgroundHex(s.cardColor);
  const winner = backgroundHex(s.winnerColor);
  const border = backgroundHex(s.cardBorder);
  const cards = Boolean(card || border || s.cardOpacity !== undefined || s.cardRadius !== undefined || winner || s.winnerEffect);
  const family = s.font === "serif" ? "Georgia, serif" : s.font === "mono" ? "monospace" : s.font === "system" ? "system-ui,sans-serif" : undefined;
  const vars = {
    "--act-font":family, "--act-text":backgroundHex(s.textColor),
    "--act-size":limit(s.questionSize,65,125,100)/100,
    "--act-weight":s.bold === undefined ? undefined : s.bold ? 700 : 400,
    "--act-card":card, "--act-ink":card ? inkOn(card) : undefined,
    "--act-opacity":limit(s.cardOpacity,20,100,100)+"%",
    "--act-radius":s.cardRadius === undefined ? undefined : limit(s.cardRadius,0,60,20)+"px",
    "--act-border":border ? "2px solid "+border : undefined,
    "--act-winner":winner, "--act-winner-ink":winner ? inkOn(winner) : undefined,
    "--act-timer":limit(s.timerSize,80,150,100)+"%",
    "--act-qr":limit(s.qrSize,60,110,100)*0.18+"cqw",
    "--act-duration":limit(s.durationMs,100,900,300)+"ms"
  } as CSSProperties;
  return <Context.Provider value={s}>
    <div className="act-style" style={vars} data-cards={cards || undefined} data-side={s.side} data-position={s.sidePosition}
      data-winner-effect={s.winnerEffect} data-animation={s.animation}>{children}</div>
  </Context.Provider>;
}

export function useActivityStyle() {
  return useContext(Context);
}

export function ActivityIllustration({fallback}: {fallback:ReactNode}) {
  const style = useActivityStyle();
  const url = style.side === "image" && uploadedMedia(style.illustrationUrl);
  return url ? <img alt="" src={url}/> : <>{fallback}</>;
}

import { AnimatePresence, motion } from "framer-motion";
import type { ReactNode } from "react";
import type { CurtainConfig, CurtainEffect } from "@annual/shared";
import { useStageReducedMotion } from "./useStageReducedMotion";
import { Snowfall } from "./Snowfall";
import "./curtain.css";

interface StageCurtainProps {
  curtain: CurtainConfig;
  open: boolean;
  effect: CurtainEffect;
  children?: ReactNode;
}

export function StageCurtain({ curtain, open, effect, children }: StageCurtainProps) {
  const reduced = useStageReducedMotion();
  const lift = curtain.opening === "lift";
  const title = curtain.title || "";
  const long = title.length > 85 || curtain.subtitle?.length > 120 || curtain.badge?.length > 48;
  const fabric = (side: number) => (
    <motion.div key={side} aria-hidden="true" className="velvet" data-side={side}
      variants={{
        closed: { x: "0%", y: "0%", scaleX: 1, scaleY: 1 },
        open: lift ? { y: "-105%", scaleY: 0.6 } : { x: `${side * 105}%`, scaleX: 0.46 }
      }} transition={{ duration: reduced ? 0 : 1.35, ease: [0.62, 0.02, 0.24, 1] }} />
  );
  return <AnimatePresence initial={false}>
    {!open && <motion.section key="curtain" className="show-welcome" data-effect={effect}
      data-compact={long} data-lift={lift} initial="open" animate="closed" exit="open">
      {lift ? fabric(0) : [fabric(-1), fabric(1)]}
      <motion.div className="curtain-scene" variants={{
        closed: { opacity: 1, transition: { delay: reduced ? 0 : 0.88, duration: reduced ? 0 : 0.45 } },
        open: { opacity: 0, transition: { duration: reduced ? 0 : 0.32 } }
      }}>
        {curtain.snow !== false && <Snowfall still={reduced}/>}
        <div className="curtain-copy">
          {curtain.badge && <span>{curtain.badge}</span>}
          <h1 style={{ fontSize: long ? 50 : title.length > 50 ? 64 : 84 }}>{title}</h1>
          {curtain.subtitle && <p>{curtain.subtitle}</p>}
        </div>
        {children}
      </motion.div>
    </motion.section>}
  </AnimatePresence>;
}

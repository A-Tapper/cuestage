import { motion } from "framer-motion";
import type { CurtainConfig, CurtainEffect } from "@annual/shared";
import { useStageReducedMotion } from "./useStageReducedMotion";

interface StageCurtainProps {
  curtain: CurtainConfig;
  open: boolean;
  effect: CurtainEffect;
}

const STARS = [
  { top: "14%", left: "12%", delay: "0s", size: 3 },
  { top: "22%", left: "26%", delay: "0.7s", size: 2 },
  { top: "18%", left: "44%", delay: "1.4s", size: 3 },
  { top: "12%", left: "66%", delay: "0.3s", size: 4 },
  { top: "28%", left: "82%", delay: "1.1s", size: 2 },
  { top: "48%", left: "18%", delay: "1.8s", size: 2 },
  { top: "62%", left: "88%", delay: "0.9s", size: 3 },
  { top: "74%", left: "22%", delay: "0.5s", size: 3 },
  { top: "78%", left: "72%", delay: "1.6s", size: 2 },
  { top: "36%", left: "9%", delay: "2.1s", size: 2 },
  { top: "40%", left: "91%", delay: "1.3s", size: 3 },
  { top: "84%", left: "48%", delay: "0.4s", size: 2 }
];

function CurtainLightingLayer({ effect }: { effect: CurtainEffect }) {
  if (effect === "spotlights") {
    return (
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="spotlight-beam-left absolute -top-10 left-[12%] w-[520px] h-[860px]" />
        <div className="spotlight-beam-right absolute -top-10 right-[12%] w-[520px] h-[860px]" />
        <div className="spotlight-beam-center absolute -top-10 left-[32%] w-[460px] h-[860px]" />
        <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-amber-400/10 to-transparent" />
      </div>
    );
  }

  if (effect === "aurora") {
    return (
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="curtain-aurora-wave absolute -inset-12" />
      </div>
    );
  }

  if (effect === "starlight") {
    return (
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div
          className="absolute inset-0"
          style={{
            background:
              "radial-gradient(560px 360px at 50% 45%, rgba(245, 158, 11, 0.14), transparent 72%)"
          }}
        />
        {STARS.map((s, idx) => (
          <span
            key={idx}
            className="curtain-star absolute rounded-full bg-amber-200 shadow-[0_0_12px_rgba(253,224,71,0.9)]"
            style={{
              top: s.top,
              left: s.left,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: s.delay
            }}
          />
        ))}
      </div>
    );
  }

  // "prism"
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none">
      <div className="curtain-prism-ray absolute -top-16 left-[10%] w-[360px] h-[900px]" />
      <div
        className="curtain-prism-ray absolute -top-16 left-[44%] w-[420px] h-[900px]"
        style={{ animationDelay: "-2.4s" }}
      />
      <div
        className="curtain-prism-ray absolute -top-16 right-[8%] w-[340px] h-[900px]"
        style={{ animationDelay: "-4.5s" }}
      />
    </div>
  );
}

export function StageCurtain({ curtain, open, effect }: StageCurtainProps) {
  const reduced = useStageReducedMotion();
  return (
    <div
      className={`absolute inset-0 z-40 overflow-hidden ${
        open ? "pointer-events-none" : "pointer-events-auto"
      }`}
    >
      {/* Left Velvet Panel */}
      <motion.div
        initial={false}
        animate={{ x: open ? "-104%" : "0%" }}
        transition={{ duration: reduced ? 0 : 1.1, ease: [0.65, 0, 0.35, 1] }}
        className="curtain-panel-left absolute inset-y-0 left-0 w-1/2"
      />

      {/* Right Velvet Panel */}
      <motion.div
        initial={false}
        animate={{ x: open ? "104%" : "0%" }}
        transition={{ duration: reduced ? 0 : 1.1, ease: [0.65, 0, 0.35, 1] }}
        className="curtain-panel-right absolute inset-y-0 right-0 w-1/2"
      />

      {/* Lighting & Center Title */}
      <motion.div
        initial={false}
        animate={{ opacity: open ? 0 : 1, scale: open ? 1.04 : 1 }}
        transition={{ duration: reduced ? 0 : 0.55, ease: "easeOut" }}
        className="absolute inset-0 flex flex-col items-center justify-center text-center px-16"
      >
        <CurtainLightingLayer effect={effect} />

        <div className="relative z-10 max-w-[820px] space-y-6">
          <div className="inline-flex items-center gap-2.5 aurora-pill px-5 py-2 text-xs font-bold uppercase tracking-[0.22em]">
            <span className="w-2 h-2 rounded-full bg-amber-300 live-dot" />
            <span>{curtain.badge}</span>
          </div>

          <h1 className="text-[76px] font-black tracking-tight leading-[1.02] text-white drop-shadow-[0_12px_40px_rgba(0,0,0,0.65)]">
            {curtain.title}
          </h1>

          <p className="text-[24px] text-slate-300 font-normal leading-relaxed max-w-[660px] mx-auto">
            {curtain.subtitle}
          </p>
        </div>
      </motion.div>
    </div>
  );
}

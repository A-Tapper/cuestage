import { QRCodeSVG } from "qrcode.react";
import { usePresentationStore } from "../store/presentationStore";

interface QrCardProps {
  size?: number;
  compact?: boolean;
}

export function QrCard({ size = 168, compact = false }: QrCardProps) {
  const deck = usePresentationStore((s) => s.deck);
  const baseUrl = deck?.publicUrl || (typeof window !== "undefined" ? window.location.origin : "");
  const cleanBase = baseUrl.replace(/\/$/, "");
  const joinUrl = deck?.id ? `${cleanBase}/join/${encodeURIComponent(deck.id)}` : `${cleanBase}/join`;
  const displayUrl = joinUrl.replace(/^https?:\/\//, "");

  return (
    <div className={`aurora-card flex flex-col items-center text-center ${compact ? "p-3.5 gap-2" : "p-5 gap-3"}`}>
      <div className="text-[11px] uppercase tracking-widest font-semibold text-amber-300">
        Подключайтесь с телефона
      </div>
      <div className="bg-white p-2.5 rounded-xl shadow-md">
        <QRCodeSVG value={joinUrl} size={size} bgColor="#FFFFFF" fgColor="#070B16" level="M" />
      </div>
      <div>
        <div className="text-sm font-bold font-mono tracking-tight text-white break-all max-w-[230px]">
          {displayUrl}
        </div>
        <div className="text-xs text-slate-300 mt-0.5">
          Опросы · Q&A · Викторина · Вход по имени
        </div>
      </div>
    </div>
  );
}

import { useEffect, useRef } from "react";

const width = 1280, height = 720;

export function Snowfall({ still }: { still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    // Repeatable weather for the display and the director's preview.
    let seed = 937;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    const flakes = Array.from({ length: 270 }, () => {
      const depth = random() ** 2;
      return { x: random() * width, y: random() * height, phase: random() * 6.28,
        speed: 25 + depth * 65, radius: 0.9 + depth * 3, alpha: 0.34 + random() * 0.6 };
    });
    const gradients = ["#bcccf4", "#e2edff", "#fff"].map((color, i) => {
      const paint = ctx.createLinearGradient(0, height - 90 + i * 22, 0, height);
      paint.addColorStop(0, "white"); paint.addColorStop(1, color);
      return paint;
    });
    let frame = 0, last = performance.now(), time = still ? 120 : 0;
    function draw(now: number) {
      if (!ctx) return;
      if (!still) frame = requestAnimationFrame(draw);
      if (now - last < 32 && now !== last) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      time += dt;
      const depth = 0.15 + 0.85 * (1 - Math.exp(-time / 42));
      const surface = (x: number, layer: number) => height - depth * (53 - layer * 17 +
        31 * Math.pow((x - 640) / 640, 4) + 10 * Math.cos(x / 88 + layer * 2) + 4 * Math.sin(x / 39 + layer));
      ctx.clearRect(0, 0, width, height);
      ctx.fillStyle = "#fff";
      for (const f of flakes) {
        f.y += dt * f.speed;
        f.x = (f.x + dt * (10 + 20 * Math.sin(time + f.phase) + 12 * Math.cos(time * 0.48)) + width) % width;
        if (f.y > surface(f.x, 0)) { f.y = -5; f.x = random() * width; }
        ctx.globalAlpha = f.alpha;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.radius, 0, 2 * Math.PI); ctx.fill();
      }
      ctx.globalAlpha = 1;
      gradients.forEach((paint, i) => {
        ctx.beginPath(); ctx.moveTo(0, height);
        for (let x = 0; x <= width; x += 8) ctx.lineTo(x, surface(x, i));
        ctx.lineTo(width, height); ctx.fillStyle = paint; ctx.fill();
      });
    }
    draw(last);
    return () => cancelAnimationFrame(frame);
  }, [still]);
  return <canvas aria-hidden="true" ref={canvas} width={width} height={height}/>;
}

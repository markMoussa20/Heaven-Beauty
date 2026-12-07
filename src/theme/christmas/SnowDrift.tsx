"use client";

import { seededRandom, XMAS } from "./config";
import { useMeasuredWidth } from "./useMeasuredWidth";

/**
 * Soft wavy snow edge with a few gold/pink glitter dots. Used over the bottom of
 * the hero and the top of the footer. The parent positions it; it never takes clicks.
 */
export function SnowDrift({
  className = "",
  seed,
}: {
  className?: string;
  seed: number;
}) {
  const { ref, width } = useMeasuredWidth<HTMLDivElement>();
  const mobile = width > 0 && width < 768;
  const height = mobile ? 34 : 56;

  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none h-[34px] md:h-[56px] ${className}`}
      ref={ref}
    >
      {width > 0 ? <Drift height={height} mobile={mobile} seed={seed} width={width} /> : null}
    </div>
  );
}

function Drift({
  width,
  height,
  mobile,
  seed,
}: {
  width: number;
  height: number;
  mobile: boolean;
  seed: number;
}) {
  const rnd = seededRandom(seed);
  const bumps = Math.max(3, Math.round(width / (mobile ? 60 : 120)));
  let d = `M0 ${height} L0 ${(height * 0.55).toFixed(1)}`;
  for (let i = 0; i < bumps; i++) {
    const x0 = (i * width) / bumps;
    const x1 = ((i + 1) * width) / bumps;
    const peak = height * (0.12 + rnd() * 0.35);
    d += ` C ${(x0 + (x1 - x0) * 0.3).toFixed(0)} ${peak.toFixed(0)}, ${(x0 + (x1 - x0) * 0.7).toFixed(0)} ${peak.toFixed(0)}, ${x1.toFixed(0)} ${(height * (0.45 + rnd() * 0.2)).toFixed(0)}`;
  }
  d += ` L${width} ${height} Z`;

  const sparkles = Array.from({ length: Math.round(width / 40) }, () => ({
    cx: rnd() * width,
    cy: height * (0.55 + rnd() * 0.4),
    r: 0.7 + rnd() * 1.1,
    fill: rnd() < 0.5 ? XMAS.gold : XMAS.light,
  }));
  const gradientId = `hb-drift-${seed}`;

  return (
    <svg
      className="block"
      height={height}
      style={{ filter: `drop-shadow(0 -3px 4px ${XMAS.accent}22)` }}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor={XMAS.light} stopOpacity=".55" />
        </linearGradient>
      </defs>
      <path d={d} fill="#fff" />
      <path d={d} fill={`url(#${gradientId})`} opacity=".9" />
      {sparkles.map((s, i) => (
        <circle
          cx={s.cx.toFixed(0)}
          cy={s.cy.toFixed(0)}
          fill={s.fill}
          key={i}
          r={s.r.toFixed(1)}
        />
      ))}
    </svg>
  );
}

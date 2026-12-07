"use client";

import { XMAS } from "./config";
import { useMeasuredWidth } from "./useMeasuredWidth";

/**
 * Fairy-light garland that hangs right under the announcement bar: 7 swags on
 * desktop, 3 on mobile, 4 twinkling bulbs per swag. Lives inside the header so it
 * always sits directly below the bar. Never takes clicks.
 */
const BULB_POSITIONS = [0.17, 0.39, 0.61, 0.83];

export function FairyLights() {
  const { ref, width } = useMeasuredWidth<HTMLDivElement>();
  const mobile = width > 0 && width < 768;
  const swags = mobile ? 3 : 7;
  const sag = mobile ? 14 : 18;
  const height = sag + 26;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 z-[2] md:-z-1"
      ref={ref}
      style={{ height }}
    >
      {width > 0 ? <Garland height={height} sag={sag} swags={swags} width={width} /> : null}
    </div>
  );
}

function Garland({
  width,
  height,
  swags,
  sag,
}: {
  width: number;
  height: number;
  swags: number;
  sag: number;
}) {
  const swagWidth = width / swags;
  const controlY = sag * 2;
  const wires: string[] = [];
  const bulbs: { x: number; y: number; tilt: number; color: string; delay: number }[] = [];
  let k = 0;

  for (let s = 0; s < swags; s++) {
    const x0 = s * swagWidth;
    const x1 = x0 + swagWidth;
    const cx = x0 + swagWidth / 2;
    wires.push(`M${x0.toFixed(1)} 2 Q${cx.toFixed(1)} ${controlY} ${x1.toFixed(1)} 2`);
    for (const t of BULB_POSITIONS) {
      const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * cx + t * t * x1;
      const y = (1 - t) * (1 - t) * 2 + 2 * (1 - t) * t * controlY + t * t * 2;
      k += 1;
      bulbs.push({
        x,
        y,
        tilt: (t - 0.5) * 30,
        color: XMAS.bulbs[(k - 1) % XMAS.bulbs.length],
        delay: (k * 0.37) % 1.8,
      });
    }
  }

  return (
    <svg
      className="block"
      height={height}
      style={{ overflow: "visible" }}
      viewBox={`0 0 ${width} ${height}`}
      width={width}
    >
      <defs>
        <filter height="3" id="hb-bulb-glow" width="3" x="-1" y="-1">
          <feGaussianBlur stdDeviation="3.2" />
        </filter>
      </defs>
      {wires.map((d) => (
        <path
          d={d}
          fill="none"
          key={d}
          stroke="#4E3A3D"
          strokeOpacity=".75"
          strokeWidth="1.3"
        />
      ))}
      {bulbs.map((bulb, index) => (
        <g
          key={index}
          transform={`translate(${bulb.x.toFixed(1)} ${bulb.y.toFixed(1)}) rotate(${bulb.tilt.toFixed(0)})`}
        >
          <circle
            className="hb-twinkle"
            cy="12"
            fill={bulb.color}
            filter="url(#hb-bulb-glow)"
            opacity=".75"
            r="9"
            style={{ animationDelay: `-${bulb.delay.toFixed(2)}s` }}
          />
          <rect fill="#5B4A3E" height="5" rx="1" width="5.2" x="-2.6" y="0" />
          <ellipse cy="11" fill={bulb.color} rx="4.3" ry="6.6" />
          <ellipse cx="-1.4" cy="9" fill="#fff" opacity=".7" rx="1.3" ry="2.4" />
        </g>
      ))}
    </svg>
  );
}

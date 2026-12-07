import type { CSSProperties } from "react";

import { seededRandom } from "./config";

/**
 * Site-wide falling snow. Pure CSS animation (no JS loop); positions come from a
 * fixed seed so server and client markup match. About 40 flakes on desktop and
 * 20 on mobile (every other flake is hidden below md), plus a few big blurred
 * foreground flakes for depth. Hidden entirely with prefers-reduced-motion.
 */
const FLAKE_COUNT = 40;
const BIG_FLAKE_COUNT = 6;
const OUTLINE = "rgba(176,81,111,.5)";

type Flake = {
  kind: "crystal" | "dot" | "big";
  left: number;
  size: number;
  duration: number;
  delay: number;
  sway: number;
  spin: number;
  opacity: number;
  mobile: boolean;
};

function buildFlakes(): Flake[] {
  const rnd = seededRandom(3);
  const flakes: Flake[] = [];
  for (let i = 0; i < FLAKE_COUNT; i++) {
    const crystal = rnd() >= 0.45;
    const duration = 8 + rnd() * 6;
    flakes.push({
      kind: crystal ? "crystal" : "dot",
      left: rnd() * 100,
      size: crystal ? 10 + rnd() * 16 : 3 + rnd() * 4,
      duration,
      delay: -rnd() * duration,
      sway: 8 + rnd() * 22,
      spin: (rnd() - 0.5) * 120,
      opacity: 0.75 + rnd() * 0.25,
      mobile: i % 2 === 0,
    });
  }
  for (let i = 0; i < BIG_FLAKE_COUNT; i++) {
    const duration = 8 + rnd() * 3;
    flakes.push({
      kind: "big",
      left: rnd() * 100,
      size: 14 + rnd() * 18,
      duration,
      delay: -rnd() * duration,
      sway: 14 + rnd() * 20,
      spin: 0,
      opacity: 0.75,
      mobile: i % 2 === 0,
    });
  }
  return flakes;
}

const FLAKES = buildFlakes();

const ARM =
  '<g><line x1="12" y1="12" x2="12" y2="1.5"/><line x1="12" y1="5" x2="9" y2="2.5"/><line x1="12" y1="5" x2="15" y2="2.5"/></g>';
const ARMS = Array.from(
  { length: 6 },
  (_, a) => `<g transform="rotate(${a * 60} 12 12)">${ARM}</g>`,
).join("");

export function Snowfall() {
  return (
    <div aria-hidden="true" className="hb-snow">
      <svg height="0" style={{ position: "absolute" }} width="0">
        <defs>
          <symbol
            dangerouslySetInnerHTML={{
              __html: `<g stroke="${OUTLINE}" stroke-width="3.2" stroke-linecap="round" fill="none" opacity=".5">${ARMS}</g><g stroke="#fff" stroke-width="1.6" stroke-linecap="round" fill="none">${ARMS}</g>`,
            }}
            id="hb-snow-crystal"
            viewBox="0 0 24 24"
          />
        </defs>
      </svg>
      {FLAKES.map((flake, index) => (
        <div
          className={`hb-snow-flake${flake.mobile ? "" : " max-md:hidden"}`}
          key={index}
          style={{
            left: `${flake.left.toFixed(2)}%`,
            opacity: flake.opacity,
            animationDuration: `${flake.duration.toFixed(2)}s`,
            animationDelay: `${flake.delay.toFixed(2)}s`,
          }}
        >
          <span
            style={
              {
                "--sway": `${flake.sway.toFixed(1)}px`,
                "--spin": `${flake.spin.toFixed(0)}deg`,
                animationDuration: `${(flake.duration / 3).toFixed(2)}s`,
              } as CSSProperties
            }
          >
            {flake.kind === "crystal" ? (
              <svg height={flake.size.toFixed(1)} width={flake.size.toFixed(1)}>
                <use href="#hb-snow-crystal" />
              </svg>
            ) : (
              <span
                className={flake.kind === "dot" ? "hb-snow-dot" : "hb-snow-big"}
                style={{
                  display: "block",
                  width: `${flake.size.toFixed(1)}px`,
                  height: `${flake.size.toFixed(1)}px`,
                }}
              />
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

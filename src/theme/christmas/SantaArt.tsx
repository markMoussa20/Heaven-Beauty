import { useId } from "react";

import { seededRandom } from "./config";

/**
 * The simple Santa hat and peeking Santa from the approved mockup
 * (santaHat() / santa() in the handoff), recoloured from red to Christmas Pink.
 */
const HAT_STOPS = ["#F08FAE", "#D2607F", "#A53A5B"] as const;
const HAT_SHADE = "#7A223D";
const FUR_SHADE = "#E9E3E1";

type Rnd = () => number;

function Fluff({ cx, cy, r, n, rnd }: { cx: number; cy: number; r: number; n: number; rnd: Rnd }) {
  const puffs = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return {
      x: cx + Math.cos(a) * r * 0.55,
      y: cy + Math.sin(a) * r * 0.55,
      rr: r * (0.55 + rnd() * 0.25),
    };
  });
  return (
    <>
      {puffs.map((p, i) => (
        <circle cx={p.x.toFixed(1)} cy={p.y.toFixed(1)} fill="#fff" key={i} r={p.rr.toFixed(1)} />
      ))}
      <circle cx={cx} cy={cy} fill="#fff" r={(r * 0.75).toFixed(1)} />
    </>
  );
}

/** Fluffy trim made of overlapping circles with a soft shadow layer. */
function Band({ x1, x2, y, h, rnd }: { x1: number; x2: number; y: number; h: number; rnd: Rnd }) {
  const step = h * 0.42;
  const shadow: { cx: number; cy: number; r: number }[] = [];
  const front: { cx: number; cy: number; r: number }[] = [];
  for (let x = x1; x <= x2; x += step) {
    const yy = y + Math.sin(x / 18) * 1.5;
    const r1 = h * (0.42 + rnd() * 0.12);
    const r2 = h * (0.4 + rnd() * 0.12);
    shadow.push({ cx: x, cy: yy + h * 0.32 + 2, r: r2 });
    front.push({ cx: x, cy: yy - h * 0.18, r: r1 }, { cx: x + step / 2, cy: yy + h * 0.28, r: r2 });
  }
  const circle = (c: { cx: number; cy: number; r: number }, i: number) => (
    <circle cx={c.cx.toFixed(1)} cy={c.cy.toFixed(1)} key={i} r={c.r.toFixed(1)} />
  );
  return (
    <>
      <g fill={FUR_SHADE}>{shadow.map(circle)}</g>
      <g fill="#fff">{front.map(circle)}</g>
      <rect fill="#fff" height={h * 0.6} width={x2 - x1 + step / 2} x={x1} y={y - h * 0.3} />
    </>
  );
}

function HatGradient({ id }: { id: string }) {
  return (
    <linearGradient id={id} x1="0" x2="1" y1="0" y2="1">
      <stop offset="0" stopColor={HAT_STOPS[0]} />
      <stop offset=".55" stopColor={HAT_STOPS[1]} />
      <stop offset="1" stopColor={HAT_STOPS[2]} />
    </linearGradient>
  );
}

export function SantaHat({ seed = 1 }: { seed?: number }) {
  const id = useId().replace(/:/g, "");
  const rnd = seededRandom(seed * 7919);
  return (
    <svg className="block h-auto w-full" viewBox="0 0 215 170" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <HatGradient id={`${id}h`} />
      </defs>
      <path
        d="M30 132 C 34 86, 64 40, 118 30 C 150 24, 176 34, 186 62 C 192 80, 191 98, 187 112 C 178 98, 166 86, 152 80 C 148 98, 152 116, 160 132 Z"
        fill={`url(#${id}h)`}
      />
      <path
        d="M152 80 C 166 86, 178 98, 187 112 C 188 92, 182 74, 168 66 C 160 70, 155 74, 152 80 Z"
        fill={HAT_SHADE}
        opacity=".45"
      />
      <path
        d="M54 114 C 60 84, 80 58, 112 46"
        fill="none"
        stroke="#fff"
        strokeLinecap="round"
        strokeOpacity=".25"
        strokeWidth="7"
      />
      <Band h={30} rnd={rnd} x1={24} x2={160} y={134} />
      <g transform="translate(187 116)">
        <circle cx="2" cy="3" fill={FUR_SHADE} r="17" />
        <Fluff cx={0} cy={0} n={9} r={17} rnd={rnd} />
      </g>
    </svg>
  );
}

const BEARD: [number, number, number][] = [
  [66, 140, 17], [142, 140, 17], [80, 160, 21], [128, 160, 21], [104, 168, 23],
  [92, 186, 15], [116, 186, 15], [104, 196, 11], [63, 122, 9], [145, 122, 9],
];

export function PeekingSanta({ seed = 1 }: { seed?: number }) {
  const id = useId().replace(/:/g, "");
  const rnd = seededRandom(seed * 104729);
  return (
    <svg className="block h-auto w-full" viewBox="0 0 215 205" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <HatGradient id={`${id}h`} />
        <radialGradient cx=".45" cy=".4" id={`${id}f`} r=".65">
          <stop offset="0" stopColor="#FFE3D1" />
          <stop offset="1" stopColor="#F2BC9B" />
        </radialGradient>
      </defs>
      <path
        d="M58 76 C 60 40, 92 14, 132 14 C 162 14, 182 32, 188 58 C 192 74, 190 90, 186 100 C 178 88, 166 78, 152 74 C 150 74, 150 74, 150 76 Z"
        fill={`url(#${id}h)`}
      />
      <path
        d="M152 74 C 166 78, 178 88, 186 100 C 188 82, 182 64, 168 56 C 160 60, 155 66, 152 74 Z"
        fill={HAT_SHADE}
        opacity=".45"
      />
      <circle cx="104" cy="114" fill={`url(#${id}f)`} r="42" />
      <circle cx="80" cy="124" fill="#F28C8C" opacity=".55" r="8" />
      <circle cx="128" cy="124" fill="#F28C8C" opacity=".55" r="8" />
      <path d="M86 108 q5 -6 10 0" fill="none" stroke="#4A2B23" strokeLinecap="round" strokeWidth="3.2" />
      <path d="M112 108 q5 -6 10 0" fill="none" stroke="#4A2B23" strokeLinecap="round" strokeWidth="3.2" />
      {BEARD.map(([x, y, r], i) => (
        <circle cx={x} cy={y + 3} fill={FUR_SHADE} key={`s${i}`} r={r} />
      ))}
      {BEARD.map(([x, y, r], i) => (
        <circle cx={x} cy={y} fill="#fff" key={`b${i}`} r={r} />
      ))}
      <path
        d="M104 134 C 94 124, 74 126, 70 140 C 84 136, 94 142, 104 138 C 114 142, 124 136, 138 140 C 134 126, 114 124, 104 134 Z"
        fill="#fff"
        stroke={FUR_SHADE}
        strokeWidth="1.5"
      />
      <circle cx="104" cy="125" fill="#EE9C86" r="7.5" />
      <path d="M99 150 q5 5 10 0" fill="none" stroke="#B5525A" strokeLinecap="round" strokeWidth="2.6" />
      <Band h={20} rnd={rnd} x1={58} x2={148} y={74} />
      <g transform="translate(186 104)">
        <circle cx="2" cy="3" fill={FUR_SHADE} r="15" />
        <Fluff cx={0} cy={0} n={9} r={15} rnd={rnd} />
      </g>
    </svg>
  );
}

export type CardDecoration = "santa-hat" | "peeking-santa";

/**
 * Overlay for a product card's top corner: hat on the top-left, peeking Santa on
 * the top-right (mirrored), tilted and allowed to overhang. Absolutely positioned,
 * so the card layout never shifts.
 */
export function ProductCardDecoration({ kind }: { kind: CardDecoration }) {
  const isSanta = kind === "peeking-santa";
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute top-0 z-[2] w-[34%]"
      style={{
        [isSanta ? "right" : "left"]: 0,
        transform: isSanta
          ? "translate(20%, -32%) rotate(14deg) scaleX(-1)"
          : "translate(-20%, -36%) rotate(-20deg)",
        filter: "drop-shadow(0 6px 8px rgba(0,0,0,.14))",
      }}
    >
      {isSanta ? <PeekingSanta seed={2} /> : <SantaHat seed={1} />}
    </div>
  );
}

import { seededRandom, XMAS } from "./config";

/**
 * Glossy baubles on gold threads at the sides of the hero, swinging slowly.
 * Desktop: 2 left of the nav, 2 right of the cart. Mobile: 3, hanging from the
 * bottom of the white header. Positioned inside the hero; never takes clicks.
 */
type Bauble = {
  side: "left" | "right";
  /** distance of the bauble's centre from that side, px */
  offset: number;
  thread: number;
  color: string;
  radius: number;
};

// Left threads stay short so the baubles hang above the first slide's title.
const DESKTOP: Bauble[] = [
  { side: "left", offset: 36, thread: 120, color: XMAS.accent, radius: 27 },
  { side: "left", offset: 70, thread: 56, color: XMAS.gold, radius: 21 },
  { side: "right", offset: 60, thread: 150, color: "#FFFFFF", radius: 22 },
  { side: "right", offset: 28, thread: 250, color: XMAS.mid, radius: 28 },
];

const MOBILE: Bauble[] = [
  { side: "left", offset: 20, thread: 70, color: XMAS.accent, radius: 18 },
  { side: "right", offset: 22, thread: 110, color: XMAS.gold, radius: 17 },
  { side: "right", offset: 54, thread: 56, color: "#FFFFFF", radius: 14 },
];

export function HangingBaubles() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-[3]">
      <div className="md:hidden">
        {MOBILE.map((bauble, i) => (
          <HangingBauble bauble={bauble} id={`hb-bm${i}`} index={i} key={i} top={0} />
        ))}
      </div>
      <div className="hidden md:block">
        {DESKTOP.map((bauble, i) => (
          <HangingBauble bauble={bauble} id={`hb-bd${i}`} index={i} key={i} top={10} />
        ))}
      </div>
    </div>
  );
}

function HangingBauble({
  bauble,
  id,
  index,
  top,
}: {
  bauble: Bauble;
  id: string;
  index: number;
  top: number;
}) {
  const { radius: r, thread, color } = bauble;
  const width = r * 2 + 8;
  return (
    <div
      className="hb-swing absolute flex flex-col items-center"
      style={{
        [bauble.side]: bauble.offset - r - 4,
        top,
        width,
        animationDelay: `-${(index * 0.9).toFixed(1)}s`,
        filter: "drop-shadow(0 6px 8px rgba(0,0,0,.18))",
      }}
    >
      <div
        style={{
          width: 1,
          height: thread,
          background: `linear-gradient(${XMAS.gold}, #B8945A)`,
        }}
      />
      <BaubleArt color={color} id={id} radius={r} seed={17 + index * 5} />
    </div>
  );
}

function BaubleArt({
  color,
  radius: r,
  id,
  seed,
}: {
  color: string;
  radius: number;
  id: string;
  seed: number;
}) {
  const rnd = seededRandom(seed);
  const glitter = Array.from({ length: 9 }, () => ({
    cx: (rnd() - 0.5) * r * 1.3,
    cy: r + (rnd() - 0.3) * r * 1.2,
    rr: 0.6 + rnd(),
  }));
  return (
    <svg
      className="block max-w-none"
      height={r * 2 + 16}
      viewBox={`${-r - 4} -10 ${r * 2 + 8} ${r * 2 + 16}`}
      width={r * 2 + 8}
    >
      <defs>
        <radialGradient cx=".35" cy=".3" id={id} r=".8">
          <stop offset="0" stopColor="#fff" stopOpacity=".95" />
          <stop offset=".22" stopColor={color} />
          <stop offset="1" stopColor={color} />
        </radialGradient>
        <clipPath id={`${id}-low`}>
          <rect height={r} width={r * 2} x={-r} y={r} />
        </clipPath>
      </defs>
      <rect fill={XMAS.gold} height="8" rx="2" width="10" x="-5" y="-8" />
      <circle cx="0" cy="-9" fill="none" r="3" stroke={XMAS.gold} strokeWidth="1.4" />
      <circle cx="0" cy={r} fill={`url(#${id})`} r={r} />
      <circle clipPath={`url(#${id}-low)`} cx="0" cy={r} fill="#000" opacity=".08" r={r} />
      {glitter.map((g, i) => (
        <circle
          cx={g.cx.toFixed(1)}
          cy={g.cy.toFixed(1)}
          fill="#fff"
          key={i}
          opacity=".8"
          r={g.rr.toFixed(1)}
        />
      ))}
      <path
        d={`M${-r * 0.85} ${r * 1.05} Q0 ${r * 1.35} ${r * 0.85} ${r * 1.05}`}
        fill="none"
        opacity=".9"
        stroke={XMAS.gold}
        strokeWidth="1.6"
      />
    </svg>
  );
}

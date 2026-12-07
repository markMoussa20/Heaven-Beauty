"use client";

import { seededRandom, XMAS } from "./config";
import { useMeasuredWidth } from "./useMeasuredWidth";

/**
 * Fir trees on snowy hills along the bottom edge of a glow section, filled with
 * the page background so the section flows into the next one. The section needs
 * matching bottom padding (see GLOW_SECTION_PADDING) so this never covers content.
 */
export function FirSkyline({ seed }: { seed: number }) {
  const { ref, width } = useMeasuredWidth<HTMLDivElement>();
  const mobile = width > 0 && width < 768;
  const height = mobile ? 80 : 130;

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 bottom-[-1px] h-[80px] md:h-[130px]"
      ref={ref}
    >
      {width > 0 ? <Skyline height={height} mobile={mobile} seed={seed} width={width} /> : null}
    </div>
  );
}

function Skyline({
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
  const fill = XMAS.pageBg;
  const hills = Math.max(3, Math.round(width / 260));
  let d = `M0 ${height} L0 ${(height * 0.62).toFixed(1)}`;
  for (let i = 0; i < hills; i++) {
    const x0 = (i * width) / hills;
    const x1 = ((i + 1) * width) / hills;
    d += ` C ${(x0 + (x1 - x0) * 0.35).toFixed(0)} ${(height * (0.42 + rnd() * 0.12)).toFixed(0)}, ${(x0 + (x1 - x0) * 0.65).toFixed(0)} ${(height * (0.42 + rnd() * 0.12)).toFixed(0)}, ${x1.toFixed(0)} ${(height * (0.6 + rnd() * 0.06)).toFixed(0)}`;
  }
  d += ` L${width} ${height} Z`;

  const treeCount = Math.round(width / (mobile ? 46 : 70));
  const trees = Array.from({ length: treeCount }, () => {
    const cx = rnd() * width;
    const treeHeight = height * (0.35 + rnd() * 0.5);
    const treeWidth = treeHeight * (0.5 + rnd() * 0.12);
    const base = height * (0.62 + rnd() * 0.12);
    let path = "";
    for (let k = 0; k < 3; k++) {
      const top = base - treeHeight + k * treeHeight * 0.24;
      const bottom = base - treeHeight * 0.28 * (2 - k);
      const tierWidth = treeWidth * (0.55 + k * 0.22);
      path += `M${cx.toFixed(1)} ${top.toFixed(1)} L${(cx + tierWidth / 2).toFixed(1)} ${bottom.toFixed(1)} L${(cx - tierWidth / 2).toFixed(1)} ${bottom.toFixed(1)} Z `;
    }
    return {
      path,
      trunk: {
        x: cx - treeWidth * 0.06,
        y: base - 2,
        w: treeWidth * 0.12,
        h: height * 0.1,
      },
    };
  });

  return (
    <svg className="block" height={height} viewBox={`0 0 ${width} ${height}`} width={width}>
      {trees.map((tree, i) => (
        <g fill={fill} key={i}>
          <path d={tree.path} />
          <rect
            height={tree.trunk.h.toFixed(1)}
            width={tree.trunk.w.toFixed(1)}
            x={tree.trunk.x.toFixed(1)}
            y={tree.trunk.y.toFixed(1)}
          />
        </g>
      ))}
      <path d={d} fill={fill} />
    </svg>
  );
}

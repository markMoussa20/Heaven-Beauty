import { describe, expect, it } from "vitest";

import {
  bundleLineKey,
  checkPicks,
  describeBundle,
  normalizePicks,
  orderLineName,
  readBundleSnapshot,
  type BundlePart,
} from "./rules";

const tint = (id: string, name: string, available = true) => ({ productId: id, name, available });

const parts: BundlePart[] = [
  { id: "brush", kind: "fixed", label: "Included", pickCount: 1, allowRepeats: true, options: [tint("p-brush", "The Cloudy Brush")] },
  {
    id: "tints",
    kind: "choice",
    label: "Choose 3 tints",
    pickCount: 3,
    allowRepeats: true,
    options: [tint("p-kind", "Heavenly Tint - Kind"), tint("p-love", "Heavenly Tint - Love"), tint("p-pure", "Heavenly Tint - Pure", false)],
  },
];

describe("checkPicks", () => {
  it("accepts a complete choice and returns everything in the bundle, fixed items first", () => {
    const result = checkPicks("Christmas Bundle", parts, [
      { partId: "tints", productId: "p-love", quantity: 2 },
      { partId: "tints", productId: "p-kind", quantity: 1 },
    ]);
    expect(result).toEqual({
      ok: true,
      picks: [
        { partId: "tints", productId: "p-kind", quantity: 1 },
        { partId: "tints", productId: "p-love", quantity: 2 },
      ],
      snapshot: [
        { part: "Included", productId: "p-brush", product: "The Cloudy Brush", quantity: 1 },
        { part: "Choose 3 tints", productId: "p-kind", product: "Heavenly Tint - Kind", quantity: 1 },
        { part: "Choose 3 tints", productId: "p-love", product: "Heavenly Tint - Love", quantity: 2 },
      ],
    });
  });

  it("refuses too few or too many picks", () => {
    expect(checkPicks("B", parts, [{ partId: "tints", productId: "p-kind", quantity: 2 }])).toMatchObject({ ok: false });
    expect(checkPicks("B", parts, [{ partId: "tints", productId: "p-kind", quantity: 4 }])).toMatchObject({ ok: false });
  });

  it("refuses items the admin did not allow, sold-out items and picks for fixed parts", () => {
    expect(checkPicks("B", parts, [{ partId: "tints", productId: "p-other", quantity: 3 }])).toMatchObject({ ok: false });
    expect(checkPicks("B", parts, [{ partId: "tints", productId: "p-pure", quantity: 3 }])).toMatchObject({
      ok: false,
      message: expect.stringContaining("Heavenly Tint - Pure"),
    });
    expect(
      checkPicks("B", parts, [
        { partId: "tints", productId: "p-kind", quantity: 3 },
        { partId: "brush", productId: "p-kind", quantity: 1 },
      ]),
    ).toMatchObject({ ok: false });
  });

  it("refuses repeats when the part does not allow them", () => {
    const noRepeats = parts.map((part) => (part.kind === "choice" ? { ...part, allowRepeats: false } : part));
    expect(checkPicks("B", noRepeats, [{ partId: "tints", productId: "p-kind", quantity: 3 }])).toMatchObject({ ok: false });
  });

  it("refuses the bundle when a fixed item is sold out", () => {
    const soldOutBrush = [{ ...parts[0], options: [tint("p-brush", "The Cloudy Brush", false)] }, parts[1]];
    expect(
      checkPicks("B", soldOutBrush, [{ partId: "tints", productId: "p-kind", quantity: 3 }]),
    ).toMatchObject({ ok: false });
  });
});

describe("bundleLineKey", () => {
  it("is the same for the same picks in any order and differs for different picks", () => {
    const a = bundleLineKey("ci", [
      { partId: "tints", productId: "p-love", quantity: 2 },
      { partId: "tints", productId: "p-kind", quantity: 1 },
    ]);
    const b = bundleLineKey("ci", [
      { partId: "tints", productId: "p-kind", quantity: 1 },
      { partId: "tints", productId: "p-love", quantity: 1 },
      { partId: "tints", productId: "p-love", quantity: 1 },
    ]);
    expect(a).toBe(b);
    expect(bundleLineKey("ci", [{ partId: "tints", productId: "p-kind", quantity: 3 }])).not.toBe(a);
    expect(bundleLineKey("ci")).toBe("ci");
  });
});

describe("normalizePicks", () => {
  it("drops empty picks", () => {
    expect(normalizePicks([{ partId: "t", productId: "p", quantity: 0 }])).toEqual([]);
  });
});

describe("describeBundle and readBundleSnapshot", () => {
  it("lists the contents for emails, admin and Wakilni", () => {
    const stored = [
      { part: "Included", productId: "p-brush", product: "The Cloudy Brush", quantity: 1 },
      { part: "Choose 3 tints", productId: "p-love", product: "Heavenly Tint - Love", quantity: 2 },
      "junk",
    ];
    expect(describeBundle(readBundleSnapshot(stored))).toBe("The Cloudy Brush; Heavenly Tint - Love x2");
    expect(readBundleSnapshot(null)).toEqual([]);
  });
});

describe("colour lines", () => {
  it("lineKey separates colours", () => {
    expect(bundleLineKey("ci", null, "c-rose")).not.toBe(bundleLineKey("ci", null, "c-black"));
    expect(bundleLineKey("ci")).toBe("ci");
  });

  it("orderLineName adds the colour", () => {
    expect(
      orderLineName({ product_name: "Glow Brush", color: { id: "c", name: "Rose", hex: "#d48a8a" } }),
    ).toBe("Glow Brush (Rose)");
  });
});

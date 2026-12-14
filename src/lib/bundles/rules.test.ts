import { describe, expect, it } from "vitest";

import {
  bundleLineKey,
  checkPicks,
  describeBundle,
  normalizePicks,
  orderLineName,
  readBundleSnapshot,
  mergeCheckoutLines,
  needsShopperInput,
  stillToChoose,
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

const brushColors = [
  { id: "c-rose", name: "Rose", hex: "#d48a8a", available: true },
  { id: "c-black", name: "Black", hex: "#000000", available: true },
];
const glow = (available = true, colors = brushColors) => ({ productId: "p-glow", name: "Glow Brush", available, colors });
const fixedGlow = (available = true, colors = brushColors): BundlePart => ({
  id: "glow",
  kind: "fixed",
  label: "Included",
  pickCount: 2,
  allowRepeats: true,
  options: [glow(available, colors)],
});
const glowChoice = (allowRepeats = true): BundlePart => ({
  id: "brushes",
  kind: "choice",
  label: "Choose 2 brushes",
  pickCount: 2,
  allowRepeats,
  options: [glow()],
});

describe("bundles with colours", () => {
  it("fixed coloured part takes one colour per unit", () => {
    const result = checkPicks("Christmas Bundle", [fixedGlow()], [
      { partId: "glow", productId: "p-glow", colorId: "c-black", quantity: 1 },
      { partId: "glow", productId: "p-glow", colorId: "c-rose", quantity: 1 },
    ]);
    expect(result).toMatchObject({
      ok: true,
      snapshot: [
        { part: "Included", productId: "p-glow", product: "Glow Brush", color: "Rose", quantity: 1 },
        { part: "Included", productId: "p-glow", product: "Glow Brush", color: "Black", quantity: 1 },
      ],
    });
  });

  it("fixed coloured part must add up", () => {
    expect(
      checkPicks("Christmas Bundle", [fixedGlow()], [{ partId: "glow", productId: "p-glow", colorId: "c-rose", quantity: 1 }]),
    ).toEqual({ ok: false, message: "Christmas Bundle: choose 2 colours for Glow Brush (you chose 1)." });
  });

  it("fixed coloured part with no available colour", () => {
    const none = brushColors.map((color) => ({ ...color, available: false }));
    const result = checkPicks("Christmas Bundle", [fixedGlow(false, none)], [
      { partId: "glow", productId: "p-glow", colorId: "c-rose", quantity: 2 },
    ]);
    expect(result).toEqual({ ok: false, message: "Christmas Bundle is not available right now: Glow Brush is out of stock." });
  });

  it("choice of a coloured product needs a colour", () => {
    expect(checkPicks("Christmas Bundle", [glowChoice()], [{ partId: "brushes", productId: "p-glow", quantity: 2 }])).toEqual({
      ok: false,
      message: "Please remove Christmas Bundle from your cart and add it again with a colour.",
    });
  });

  it("fixed coloured part with no picks asks to add the bundle again", () => {
    expect(checkPicks("Christmas Bundle", [fixedGlow()], [])).toEqual({
      ok: false,
      message: "Please remove Christmas Bundle from your cart and add it again with a colour.",
    });
  });

  it("fixed coloured part with a pick without a colour asks to add the bundle again", () => {
    expect(checkPicks("Christmas Bundle", [fixedGlow()], [{ partId: "glow", productId: "p-glow", quantity: 2 }])).toEqual({
      ok: false,
      message: "Please remove Christmas Bundle from your cart and add it again with a colour.",
    });
  });

  it("fixed coloured part picked partly in colours still counts the picks", () => {
    expect(
      checkPicks("Christmas Bundle", [fixedGlow()], [
        { partId: "glow", productId: "p-glow", colorId: "c-rose", quantity: 1 },
        { partId: "glow", productId: "p-glow", colorId: "c-black", quantity: 2 },
      ]),
    ).toEqual({ ok: false, message: "Christmas Bundle: choose 2 colours for Glow Brush (you chose 3)." });
  });

  it("refuses a colour on a product without colours", () => {
    expect(checkPicks("B", parts, [{ partId: "tints", productId: "p-kind", colorId: "c-rose", quantity: 3 }])).toEqual({
      ok: false,
      message: "B has changed. Please choose its items again.",
    });
  });

  it("no-repeat part allows one product in two colours", () => {
    const part = glowChoice(false);
    expect(
      checkPicks("B", [part], [
        { partId: "brushes", productId: "p-glow", colorId: "c-rose", quantity: 1 },
        { partId: "brushes", productId: "p-glow", colorId: "c-black", quantity: 1 },
      ]),
    ).toMatchObject({ ok: true });
    expect(checkPicks("B", [part], [{ partId: "brushes", productId: "p-glow", colorId: "c-rose", quantity: 2 }])).toEqual({
      ok: false,
      message: 'B: each item in "Choose 2 brushes" can be chosen only once.',
    });
  });

  it("sold-out colour is refused", () => {
    const part = glowChoice();
    part.options = [glow(true, [{ ...brushColors[0], available: false }, brushColors[1]])];
    expect(checkPicks("Christmas Bundle", [part], [{ partId: "brushes", productId: "p-glow", colorId: "c-rose", quantity: 2 }])).toEqual({
      ok: false,
      message: "Glow Brush in Rose is not available in Christmas Bundle right now. Please choose another.",
    });
  });

  it("needsShopperInput", () => {
    expect(needsShopperInput([fixedGlow()])).toBe(true);
    expect(needsShopperInput([parts[0]])).toBe(false);
    expect(needsShopperInput(parts)).toBe(true);
  });

  it("describeBundle writes the colour", () => {
    expect(
      describeBundle([
        { product: "Glow Brush", color: "Rose", quantity: 1 },
        { product: "Glow Brush", color: "Black", quantity: 1 },
      ]),
    ).toBe("Glow Brush - Rose; Glow Brush - Black");
    expect(describeBundle([{ product: "Glow Brush", color: "Rose", quantity: 2 }])).toBe("Glow Brush - Rose x2");
  });

  it("readBundleSnapshot keeps the colour and line keys separate colours", () => {
    expect(readBundleSnapshot([{ part: "I", productId: "p", product: "Glow Brush", color: "Rose", quantity: 1 }])[0].color).toBe("Rose");
    expect(readBundleSnapshot([{ part: "I", productId: "p", product: "Glow Brush", color: "", quantity: 1 }])[0]).not.toHaveProperty("color");
    const a = bundleLineKey("ci", [{ partId: "t", productId: "p", colorId: "c-rose", quantity: 1 }]);
    expect(a).toContain("t:p/c-rosex1");
    expect(a).not.toBe(bundleLineKey("ci", [{ partId: "t", productId: "p", colorId: "c-black", quantity: 1 }]));
  });
});

describe("mergeCheckoutLines", () => {
  it("mergeCheckoutLines keeps colours apart", () => {
    const merged = mergeCheckoutLines([
      { countryItemId: "ci", quantity: 1, colorId: "c-rose" },
      { countryItemId: "ci", quantity: 1, colorId: "c-black" },
      { countryItemId: "ci", quantity: 2, colorId: "c-rose" },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged.find((line) => line.colorId === "c-rose")?.quantity).toBe(3);
    expect(merged.find((line) => line.colorId === "c-black")?.quantity).toBe(1);
  });
});

describe("stillToChoose", () => {
  it("counts what the shopper still has to pick, fixed coloured parts included", () => {
    const bundle = [...parts, fixedGlow()];
    expect(stillToChoose(bundle, [])).toBe(5);
    expect(
      stillToChoose(bundle, [
        { partId: "tints", productId: "p-love", quantity: 2 },
        { partId: "glow", productId: "p-glow", colorId: "c-rose", quantity: 1 },
      ]),
    ).toBe(2);
  });

  it("ignores fixed parts without colours and never goes below zero", () => {
    expect(stillToChoose([parts[0]], [])).toBe(0);
    expect(stillToChoose([glowChoice()], [{ partId: "brushes", productId: "p-glow", colorId: "c-rose", quantity: 3 }])).toBe(0);
  });
});

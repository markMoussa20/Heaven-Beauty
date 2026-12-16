import { describe, expect, it } from "vitest";

import { formatAreebaAmount } from "./amount";

describe("formatAreebaAmount", () => {
  it("uses two decimals for USD, EGP and AED", () => {
    expect(formatAreebaAmount(26, "USD")).toBe("26.00");
    expect(formatAreebaAmount(27.4, "usd")).toBe("27.40");
    expect(formatAreebaAmount(1598, "EGP")).toBe("1598.00");
    expect(formatAreebaAmount(35, "AED")).toBe("35.00");
  });

  it("uses three decimals for the Jordanian dinar, as areeba requires", () => {
    expect(formatAreebaAmount(1, "JOD")).toBe("1.000");
    expect(formatAreebaAmount(22.5, "JOD")).toBe("22.500");
  });

  it("uses no decimals for zero-decimal currencies", () => {
    expect(formatAreebaAmount(1500, "JPY")).toBe("1500");
  });

  it("does not drift on amounts that are not exact in binary", () => {
    expect(formatAreebaAmount(0.1 + 0.2, "USD")).toBe("0.30");
    expect(formatAreebaAmount(23.4 + 4, "JOD")).toBe("27.400");
  });
});

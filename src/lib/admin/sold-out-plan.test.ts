import { describe, expect, it } from "vitest";

import { planSoldOutSync } from "./sold-out-plan";

describe("planSoldOutSync", () => {
  it("adds new ids and removes unticked ones", () => {
    expect(planSoldOutSync(["a", "b", "c"], ["a", "b"], ["b", "c"])).toEqual({ insert: ["c"], remove: ["a"] });
  });
  it("ignores ids of other products and duplicates", () => {
    expect(planSoldOutSync(["a"], [], ["a", "a", "x"])).toEqual({ insert: ["a"], remove: [] });
  });
  it("removes everything when nothing is submitted", () => {
    expect(planSoldOutSync(["a"], ["a"], [])).toEqual({ insert: [], remove: ["a"] });
  });
});

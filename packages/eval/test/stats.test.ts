import { describe, expect, it } from "vitest";
import { bootstrap, median, wilson } from "../src/stats.js";

describe("stats", () => {
  it("wilson matches a textbook value (8/10)", () => {
    const [lo, hi] = wilson(8, 10);
    expect(lo).toBeCloseTo(0.4902, 3);
    expect(hi).toBeCloseTo(0.9433, 3);
  });
  it("wilson stays inside [0,1] at the edges", () => {
    expect(wilson(0, 9)[0]).toBe(0);
    expect(wilson(9, 9)[1]).toBe(1);
  });
  it("bootstrap is deterministic and brackets the point estimate", () => {
    const xs = [0.2, 0.5, 0.9, 0.4, 0.7, 0.6, 0.3, 0.8];
    const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length;
    const a = bootstrap(xs, mean), b = bootstrap(xs, mean);
    expect(a).toEqual(b);
    expect(a[0]).toBeLessThan(mean(xs));
    expect(a[1]).toBeGreaterThan(mean(xs));
  });
  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
});

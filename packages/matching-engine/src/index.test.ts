import { describe, expect, it } from "vitest";
import { calculate, sqrt } from "./index";
describe("fixed point matching", () => {
  it("aggregates wallets and distributes every unit deterministically", () => {
    const rows = [
      { project: "a", contributor: "x", amount: "9" },
      { project: "a", contributor: "x", amount: "7" },
      { project: "a", contributor: "y", amount: "16" },
      { project: "b", contributor: "z", amount: "100" },
    ];
    const result = calculate(rows, 101n);
    expect(result.projects[0].allocation).toBe("101");
    expect(result.projects[1].allocation).toBe("0");
    expect(calculate(rows.reverse(), 101n)).toEqual(result);
  });
  it("leaves zero score pools unallocated", () =>
    expect(
      calculate([{ project: "a", contributor: "x", amount: "2" }], 10n)
        .unallocated,
    ).toBe("10"));
  it("handles large integers", () => {
    const n = 10n ** 100n;
    expect(sqrt(n * n)).toBe(n);
  });
  it("conserves rounding units", () => {
    const rows = ["b", "a", "c"].flatMap((project) =>
      ["x", "y"].map((contributor) => ({ project, contributor, amount: "1" })),
    );
    expect(calculate(rows, 2n).projects.map((p) => p.allocation)).toEqual([
      "1",
      "1",
      "0",
    ]);
  });
});

describe("large datasets", () => {
  it("conserves a large pool across thousands of contributors", () => {
    const rows = Array.from({ length: 3000 }, (_, i) => ({
      project: "p" + (i % 7),
      contributor: "wallet" + i,
      amount: (10n ** 30n + BigInt(i)).toString(),
    }));
    const pool = 10n ** 35n + 17n;
    const result = calculate(rows, pool);
    expect(
      result.projects.reduce((sum, p) => sum + BigInt(p.allocation), 0n),
    ).toBe(pool);
    expect(calculate(rows.reverse(), pool)).toEqual(result);
  });
});

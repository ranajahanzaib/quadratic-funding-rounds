import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";

export const VERSION = "qf-fixed-v1";
export const SCALE = 10n ** 18n;
export type Contribution = {
  project: string;
  contributor: string;
  amount: string;
};
export function sqrt(n: bigint): bigint {
  if (n < 0n) throw new Error("Negative square root");
  if (n < 2n) return n;
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  while (true) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
export function calculate(input: Contribution[], pool: bigint) {
  if (pool < 0n) throw new Error("Negative pool");
  const groups = new Map<string, Map<string, bigint>>();
  for (const row of input) {
    if (!row.project || !row.contributor || !/^\d+$/.test(row.amount))
      throw new Error("Invalid contribution");
    const amount = BigInt(row.amount);
    if (!amount) continue;
    const project = row.project.toLowerCase(),
      contributor = row.contributor.toLowerCase();
    const group = groups.get(project) ?? new Map<string, bigint>();
    group.set(contributor, (group.get(contributor) ?? 0n) + amount);
    groups.set(project, group);
  }
  const canonical = [...groups]
    .sort(([a], [b]) => cmp(a, b))
    .flatMap(([project, group]) =>
      [...group]
        .sort(([a], [b]) => cmp(a, b))
        .map(([contributor, amount]) => ({
          project,
          contributor,
          amount: amount.toString(),
        })),
    );
  const datasetHash = bytesToHex(
    sha256(utf8ToBytes(JSON.stringify(canonical))),
  );
  const projects = [...groups]
    .sort(([a], [b]) => cmp(a, b))
    .map(([project, group]) => {
      let total = 0n,
        roots = 0n;
      for (const amount of group.values()) {
        total += amount;
        roots += sqrt(amount * SCALE * SCALE);
      }
      const score = roots * roots - total * SCALE * SCALE;
      return {
        project,
        total,
        contributors: group.size,
        score: score > 0n ? score : 0n,
        allocation: 0n,
        adjustment: 0n,
        remainder: 0n,
      };
    });
  const totalScore = projects.reduce((s, p) => s + p.score, 0n);
  if (totalScore) {
    for (const p of projects) {
      p.allocation = (pool * p.score) / totalScore;
      p.remainder = (pool * p.score) % totalScore;
    }
    let left = pool - projects.reduce((s, p) => s + p.allocation, 0n);
    const ranked = [...projects]
      .filter((p) => p.score > 0n)
      .sort((a, b) =>
        a.remainder > b.remainder
          ? -1
          : a.remainder < b.remainder
            ? 1
            : cmp(a.project, b.project),
      );
    for (const p of ranked) {
      if (!left) break;
      p.allocation++;
      p.adjustment++;
      left--;
    }
  }
  return {
    version: VERSION,
    datasetHash,
    canonical,
    projects: projects.map((p) => ({
      project: p.project,
      total: p.total.toString(),
      contributors: p.contributors,
      score: p.score.toString(),
      allocation: p.allocation.toString(),
      adjustment: p.adjustment.toString(),
    })),
    unallocated: (
      pool - projects.reduce((s, p) => s + p.allocation, 0n)
    ).toString(),
  };
}

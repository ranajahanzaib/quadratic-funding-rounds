import { StandardMerkleTree } from "@openzeppelin/merkle-tree";
export const LEAF_TYPES = [
  "uint256",
  "address",
  "uint256",
  "bytes32",
  "address",
  "uint256",
  "uint256",
];
export type Leaf = [string, string, string, string, string, string, string];
export function distribute(leaves: Leaf[]) {
  const indices = new Set<string>(),
    projects = new Set<string>();
  for (const leaf of leaves) {
    if (indices.has(leaf[5]) || projects.has(leaf[3].toLowerCase()))
      throw new Error("Duplicate index or project");
    indices.add(leaf[5]);
    projects.add(leaf[3].toLowerCase());
  }
  const sorted = [...leaves].sort((a, b) =>
    BigInt(a[5]) < BigInt(b[5]) ? -1 : BigInt(a[5]) > BigInt(b[5]) ? 1 : 0,
  );
  const tree = StandardMerkleTree.of(sorted, LEAF_TYPES);
  return {
    root: tree.root,
    types: LEAF_TYPES,
    entries: [...tree.entries()].map(([i, leaf]) => ({
      leaf,
      proof: tree.getProof(i),
    })),
  };
}

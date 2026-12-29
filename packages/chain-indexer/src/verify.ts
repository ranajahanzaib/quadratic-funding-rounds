import {
  keccak256,
  parseAbi,
  stringToHex,
  type Abi,
  type PublicClient,
} from "viem";
import { calculate } from "../../matching-engine/src/index";
import { distribute } from "../../merkle-distribution/src/index";
import { reconstruct, type SnapshotManifest } from "./reconstruct";
const abi = parseAbi([
  "function configHash() view returns (bytes32)",
  "function matchingPool() view returns (uint256)",
  "function roundId() view returns (uint256)",
  "function end() view returns (uint64)",
  "function root() view returns (bytes32)",
  "function allocationTotal() view returns (uint256)",
  "function manifestHash() view returns (bytes32)",
  "function projects(bytes32) view returns (address)",
  "function approved(bytes32) view returns (bool)",
]);
export async function verifySnapshot(
  client: PublicClient,
  m: SnapshotManifest,
  from = 0n,
) {
  if (
    !m.round ||
    !/^0x[0-9a-fA-F]{40}$/.test(m.round) ||
    !/^\d+$/.test(m.snapshotBlock)
  )
    throw new Error("Missing snapshot identity");
  const chainId = await client.getChainId();
  if (chainId !== m.chainId) throw new Error("Chain mismatch");
  const blockNumber = BigInt(m.snapshotBlock);
  const block = await client.getBlock({ blockNumber });
  if (block.hash?.toLowerCase() !== m.snapshotHash?.toLowerCase())
    throw new Error("Snapshot hash mismatch");
  const read = (functionName: string, args: unknown[] = [], at?: bigint) =>
    client.readContract({
      address: m.round,
      abi: abi as Abi,
      functionName,
      args,
      blockNumber: at,
    });
  const [config, pool, id, end, root, committedTotal, committedManifest] =
    await Promise.all([
      read("configHash", [], blockNumber),
      read("matchingPool", [], blockNumber),
      read("roundId", [], blockNumber),
      read("end", [], blockNumber),
      read("root"),
      read("allocationTotal"),
      read("manifestHash"),
    ]);
  if (
    String(config).toLowerCase() !== m.configHash?.toLowerCase() ||
    String(pool) !== m.pool ||
    block.timestamp < BigInt(end as bigint)
  )
    throw new Error("Snapshot configuration or pool mismatch");
  const rows = await reconstruct(client, m.round, from, blockNumber);
  const calc = calculate(rows, BigInt(m.pool));
  const allocations = new Map(
    calc.projects.map((p) => [p.project, p.allocation]),
  );
  const differences: string[] = [];
  for (const l of m.leaves) {
    if (
      l[0] !== String(chainId) ||
      l[1].toLowerCase() !== m.round.toLowerCase() ||
      l[2] !== String(id) ||
      allocations.get(l[3].toLowerCase()) !== l[6]
    )
      differences.push(l[3]);
    const [recipient, approved] = await Promise.all([
      read("projects", [l[3]], blockNumber),
      read("approved", [l[3]], blockNumber),
    ]);
    if (String(recipient).toLowerCase() !== l[4].toLowerCase() || !approved)
      differences.push(l[3]);
  }
  const missing = calc.projects
    .filter(
      (p) =>
        BigInt(p.allocation) > 0n &&
        !m.leaves.some((l) => l[3].toLowerCase() === p.project),
    )
    .map((p) => p.project);
  const tree = distribute(m.leaves);
  const after = await client.getBlock({ blockNumber });
  if (after.hash !== block.hash)
    throw new Error("Snapshot reorganized during verification");
  const allocationTotal = calc.projects.reduce(
    (sum, p) => sum + BigInt(p.allocation),
    0n,
  );
  const totalMatches = allocationTotal === BigInt(committedTotal as bigint);
  const manifestHashMatches =
    keccak256(stringToHex(JSON.stringify(m))).toLowerCase() ===
    String(committedManifest).toLowerCase();
  const currentRoot = await read("root");
  if (String(currentRoot).toLowerCase() !== String(root).toLowerCase())
    throw new Error("Root changed during verification");
  const rootMatches =
    tree.root.toLowerCase() === String(root).toLowerCase() &&
    tree.root.toLowerCase() === m.proposedRoot.toLowerCase();
  return {
    verified:
      rootMatches && totalMatches && !differences.length && !missing.length,
    totalMatches,
    manifestHashMatches,
    rootMatches,
    calculatedRoot: tree.root,
    onChainRoot: root,
    datasetHash: calc.datasetHash,
    differences,
    missing,
    snapshotHash: block.hash,
  };
}

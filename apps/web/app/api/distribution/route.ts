import {
  createPublicClient,
  http,
  keccak256,
  parseAbi,
  stringToHex,
  type Address,
} from "viem";
import { reconstruct } from "../../../../../packages/chain-indexer/src/reconstruct";
import { calculate } from "../../../../../packages/matching-engine/src/index";
import {
  distribute,
  type Leaf,
} from "../../../../../packages/merkle-distribution/src/index";
const abi = parseAbi([
  "function roundId() view returns (uint256)",
  "function matchingPool() view returns (uint256)",
  "function configHash() view returns (bytes32)",
  "function end() view returns (uint64)",
  "function projects(bytes32) view returns (address)",
  "function approved(bytes32) view returns (bool)",
]);
const created = parseAbi([
  "event RoundCreated(uint256 indexed id, address indexed round, address indexed organizer)",
])[0];
export async function POST(request: Request) {
  try {
    const { round } = (await request.json()) as { round: Address };
    if (
      !/^0x[0-9a-fA-F]{40}$/.test(round) ||
      !process.env.QF_RPC_URL ||
      !process.env.QF_FACTORY
    )
      throw new Error("Round or chain configuration missing");
    const client = createPublicClient({
      transport: http(process.env.QF_RPC_URL),
    });
    const chainId = await client.getChainId();
    if (![31337, 11155111, 84532].includes(chainId))
      throw new Error("Unsupported chain");
    const from = BigInt(process.env.QF_FROM_BLOCK ?? "0");
    const latest = await client.getBlockNumber();
    const height = latest - BigInt(chainId === 31337 ? 0 : 12);
    if (height < from) throw new Error("Insufficient confirmations");
    const events = await client.getLogs({
      address: process.env.QF_FACTORY as Address,
      event: created,
      args: { round },
      fromBlock: from,
      toBlock: height,
    });
    if (!events.length)
      throw new Error("Round is not registered with the configured factory");
    const block = await client.getBlock({ blockNumber: height });
    const read = (functionName: string, args: unknown[] = []) =>
      client.readContract({
        address: round,
        abi: abi as import("viem").Abi,
        functionName,
        args,
        blockNumber: height,
      });
    const [id, pool, config, end] = await Promise.all([
      read("roundId"),
      read("matchingPool"),
      read("configHash"),
      read("end"),
    ]);
    if (block.timestamp < BigInt(end as bigint))
      throw new Error("Contribution period has not ended");
    const contributions = await reconstruct(client, round, from, height);
    const calculation = calculate(contributions, BigInt(pool as bigint));
    const leaves: Leaf[] = [];
    for (const p of calculation.projects.filter(
      (p) => BigInt(p.allocation) > 0n,
    )) {
      const [recipient, approved] = await Promise.all([
        read("projects", [p.project]),
        read("approved", [p.project]),
      ]);
      if (!approved) throw new Error("Unapproved project in dataset");
      leaves.push([
        String(chainId),
        round,
        String(id),
        p.project,
        String(recipient),
        String(leaves.length),
        p.allocation,
      ]);
    }
    if (!leaves.length)
      throw new Error("No positive matching scores; pool remains unallocated");
    const tree = distribute(leaves);
    const manifest = {
      ...tree,
      leaves,
      contributions,
      pool: String(pool),
      proposedRoot: tree.root,
      calculationVersion: calculation.version,
      datasetHash: calculation.datasetHash,
      chainId,
      round,
      snapshotBlock: String(height),
      snapshotHash: block.hash,
      configHash: String(config),
      totalMatchingAllocation: String(
        BigInt(pool as bigint) - BigInt(calculation.unallocated),
      ),
    };
    if ((await client.getBlock({ blockNumber: height })).hash !== block.hash)
      throw new Error("Snapshot reorganized");
    return Response.json({
      manifest,
      manifestHash: keccak256(stringToHex(JSON.stringify(manifest))),
    });
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 400 });
  }
}

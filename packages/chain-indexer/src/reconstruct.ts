import { parseAbi, type Address, type Hex, type PublicClient } from "viem";
export const contributionEvent = parseAbi([
  "event Contribution(address indexed contributor, bytes32 indexed project, uint256 amount, bytes32 credential, address gate)",
])[0];
export async function reconstruct(
  client: PublicClient,
  round: Address,
  from: bigint,
  to: bigint,
) {
  const rows: { project: string; contributor: string; amount: string }[] = [];
  if (from < 0n || to < from) throw new Error("Invalid snapshot range");
  for (let start = from; start <= to; start += 2000n) {
    const end = start + 1999n < to ? start + 1999n : to;
    const logs = await client.getLogs({
      address: round,
      event: contributionEvent,
      fromBlock: start,
      toBlock: end,
      strict: true,
    });
    for (const log of logs) {
      if (log.removed) throw new Error("Removed log");
      rows.push({
        project: log.args.project,
        contributor: log.args.contributor,
        amount: log.args.amount.toString(),
      });
    }
  }
  return rows;
}
export type SnapshotManifest = {
  chainId: number;
  round: Address;
  snapshotBlock: string;
  snapshotHash: Hex;
  configHash: Hex;
  pool: string;
  proposedRoot: Hex;
  leaves: [string, string, string, string, string, string, string][];
};

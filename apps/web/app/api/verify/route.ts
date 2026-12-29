import { createPublicClient, http } from "viem";
import type { SnapshotManifest } from "../../../../../packages/chain-indexer/src/reconstruct";
import { verifySnapshot } from "../../../../../packages/chain-indexer/src/verify";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    if (!process.env.QF_RPC_URL) throw new Error("RPC not configured");
    const raw = await request.text();
    if (raw.length > 1_000_000) throw new Error("Manifest too large");
    const manifest = JSON.parse(raw) as SnapshotManifest;
    const client = createPublicClient({
      transport: http(process.env.QF_RPC_URL),
    });
    const chain = await client.getChainId();
    if (![31337, 11155111, 84532].includes(chain))
      throw new Error("Unsupported chain");
    const result = await verifySnapshot(
      client,
      manifest,
      BigInt(process.env.QF_FROM_BLOCK ?? "0"),
    );
    return Response.json(result);
  } catch (e) {
    return Response.json(
      { verified: false, error: String(e) },
      { status: 400 },
    );
  }
}

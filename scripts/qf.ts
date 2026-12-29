import { inspect } from "@qf/attestations";
import { reconstruct, sync, verifySnapshot } from "@qf/chain-indexer";
import { calculate } from "@qf/matching-engine";
import { distribute, type Leaf } from "@qf/merkle-distribution";
import { datasetSchema } from "@qf/shared";
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import {
  createPublicClient,
  http,
  type Abi,
  type Address,
  type Hex,
} from "viem";
const args = process.argv.slice(2).filter((a) => a !== "--json");
const [area, action, file, extra] = args;
const read = async (p: string) => JSON.parse(await readFile(p, "utf8"));
const client = () => {
  if (!process.env.QF_RPC_URL) throw new Error("Set QF_RPC_URL");
  return createPublicClient({ transport: http(process.env.QF_RPC_URL) });
};
const address = (s: string | undefined) => {
  if (!s || !/^0x[0-9a-fA-F]{40}$/.test(s)) throw new Error("Expected address");
  return s as Address;
};
async function main() {
  if (area === "matching" && ["calculate", "verify"].includes(action)) {
    const data = await read(file);
    const result = calculate(
      datasetSchema.parse(data.contributions),
      BigInt(data.pool),
    );
    if (
      action === "verify" &&
      JSON.stringify(result) !== JSON.stringify(await read(extra))
    )
      throw new Error("Calculation differs");
    return result;
  }
  if (area === "merkle" && action === "generate")
    return distribute((await read(file)).leaves as Leaf[]);
  if (area === "merkle" && action === "proof") {
    const manifest = await read(file);
    const entry = manifest.entries.find(
      (e: { leaf: Leaf }) => e.leaf[5] === extra,
    );
    if (!entry) throw new Error("Index not found");
    return entry;
  }
  if (area === "distribution" && action === "verify") {
    const result = await verifySnapshot(
      client(),
      await read(file),
      BigInt(process.env.QF_FROM_BLOCK ?? "0"),
    );
    if (!result.verified) process.exitCode = 2;
    return result;
  }
  if (area === "contributions" && action === "snapshot") {
    const c = client(),
      block = await c.getBlock({ blockNumber: BigInt(extra) });
    return {
      blockHash: block.hash,
      blockNumber: block.number,
      contributions: await reconstruct(
        c,
        address(file),
        BigInt(process.env.QF_FROM_BLOCK ?? "0"),
        block.number,
      ),
    };
  }
  if (area === "distribution" && action === "compare") {
    const manifest = await read(file);
    const result = calculate(
      datasetSchema.parse(manifest.contributions),
      BigInt(manifest.pool),
    );
    const tree = distribute(manifest.leaves as Leaf[]);
    const allocations = new Map(
      result.projects.map((p) => [p.project, p.allocation]),
    );
    const differences = manifest.leaves.filter(
      (l: Leaf) => allocations.get(l[3].toLowerCase()) !== l[6],
    );
    const missing = result.projects.filter(
      (p) =>
        BigInt(p.allocation) > 0n &&
        !manifest.leaves.some((l: Leaf) => l[3].toLowerCase() === p.project),
    );
    const matches =
      tree.root.toLowerCase() === String(manifest.proposedRoot).toLowerCase() &&
      !differences.length &&
      !missing.length;
    if (!matches) process.exitCode = 2;
    return {
      matches,
      calculatedRoot: tree.root,
      proposedRoot: manifest.proposedRoot,
      differences,
      missing,
      datasetHash: result.datasetHash,
      warning:
        "Input provenance and snapshot must be independently checked against the chain.",
    };
  }
  if (area === "distribution" && action === "export") {
    const data = await read(file);
    if (!extra) throw new Error("Output path required");
    await writeFile(extra, JSON.stringify(data, null, 2));
    return {
      output: extra,
      sha256: createHash("sha256")
        .update(JSON.stringify(data, null, 2))
        .digest("hex"),
    };
  }
  if (area === "round" && action === "fetch") {
    const c = client();
    const a = address(file);
    const { default: abi } = await import(
      "../packages/contract-abis/generated/QuadraticFundingRound.json",
      { with: { type: "json" } }
    );
    return c.multicall({
      contracts: [
        "organizer",
        "roundId",
        "state",
        "matchingPool",
        "root",
        "configHash",
      ].map((functionName) => ({ address: a, abi: abi as Abi, functionName })),
      allowFailure: false,
    });
  }
  if (area === "contributions" && action === "reconstruct") {
    if (!extra) throw new Error("Provide index path");
    return sync(
      client(),
      address(file),
      extra,
      BigInt(process.env.QF_FROM_BLOCK ?? "0"),
      Number(process.env.QF_CONFIRMATIONS ?? 12),
    );
  }
  if (area === "attestations" && action === "inspect")
    return inspect(client(), address(file), extra as Hex);
  throw new Error(
    "Usage: qf {round fetch ADDRESS | contributions reconstruct ADDRESS INDEX | attestations inspect EAS UID | matching calculate FILE | matching verify INPUT RESULT | merkle generate FILE | merkle proof FILE INDEX | distribution compare FILE | distribution export FILE OUTPUT} [--json]",
  );
}
main()
  .then((r) =>
    console.log(
      JSON.stringify(
        r,
        (_, v) => (typeof v === "bigint" ? v.toString() : v),
        2,
      ),
    ),
  )
  .catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });

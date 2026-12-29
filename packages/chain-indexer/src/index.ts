import { readFile, rename, writeFile } from "node:fs/promises";
import type { Address, Log, PublicClient } from "viem";
type Checkpoint = { number: string; hash: string; logs: Log[] };
type Store = {
  version: 2;
  chainId: number;
  address: string;
  from: string;
  blocks: Checkpoint[];
};

/** Persist confirmed log ranges with a canonical hash at each range boundary. */
export async function sync(
  client: PublicClient,
  address: Address,
  path: string,
  from: bigint,
  confirmations = 12,
  progress: (n: bigint) => void = () => {},
) {
  if (from < 0n || confirmations < 0 || !Number.isSafeInteger(confirmations))
    throw new Error("Invalid sync range");
  const chainId = await client.getChainId();
  let store: Store = {
    version: 2,
    chainId,
    address: address.toLowerCase(),
    from: String(from),
    blocks: [],
  };
  try {
    store = JSON.parse(await readFile(path, "utf8")) as Store;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
  }
  if (
    store.version !== 2 ||
    store.chainId !== chainId ||
    store.address !== address.toLowerCase() ||
    store.from !== String(from)
  )
    throw new Error("Index identity or format mismatch");
  const latest = await client.getBlockNumber(),
    safe = latest - BigInt(confirmations);
  while (store.blocks.length) {
    const last = store.blocks[store.blocks.length - 1];
    const height = BigInt(last.number);
    if (
      height <= safe &&
      (await client.getBlock({ blockNumber: height })).hash === last.hash
    )
      break;
    store.blocks.pop();
  }
  const save = async () => {
    await writeFile(
      path + ".tmp",
      JSON.stringify(store, (_, v) =>
        typeof v === "bigint" ? v.toString() : v,
      ),
    );
    await rename(path + ".tmp", path);
  };
  const last = store.blocks.at(-1);
  let start = last ? BigInt(last.number) + 1n : from;
  while (start <= safe) {
    const end = start + 999n < safe ? start + 999n : safe;
    const before = await client.getBlock({ blockNumber: end });
    if (!before.hash) throw new Error("Missing checkpoint hash");
    const logs = await client.getLogs({
      address,
      fromBlock: start,
      toBlock: end,
    });
    const after = await client.getBlock({ blockNumber: end });
    const previous = store.blocks.at(-1);
    if (
      after.hash !== before.hash ||
      (previous &&
        (await client.getBlock({ blockNumber: BigInt(previous.number) }))
          .hash !== previous.hash)
    )
      throw new Error("Chain reorganized during sync; retry");
    const unique = [
      ...new Map(
        logs.map((l) => [l.transactionHash + ":" + l.logIndex, l]),
      ).values(),
    ];
    store.blocks.push({ number: String(end), hash: before.hash, logs: unique });
    await save();
    progress(end);
    start = end + 1n;
  }
  await save();
  return store;
}
export { reconstruct } from "./reconstruct";
export { verifySnapshot } from "./verify";

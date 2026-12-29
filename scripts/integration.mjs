import { verifySnapshot } from "@qf/chain-indexer";
import { calculate } from "@qf/matching-engine";
import { distribute } from "@qf/merkle-distribution";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  keccak256,
  parseEventLogs,
  stringToHex,
} from "viem";
const rpc = process.env.QF_RPC_URL;
if (!rpc) throw new Error("Set QF_RPC_URL to the local Anvil endpoint");
const transport = http(rpc),
  client = createPublicClient({ transport });
assert.equal(await client.getChainId(), 31337);
const chain = defineChain({
  id: 31337,
  name: "Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
});
const wallet = createWalletClient({ chain, transport });
const accounts = await wallet.getAddresses(),
  owner = accounts[0];
const d = JSON.parse(
  await readFile(
    (process.env.QF_DEPLOYMENTS_DIR ?? "deployments") + "/local.json",
    "utf8",
  ),
);
const abi = async (n) =>
  JSON.parse(await readFile("contracts/artifacts/" + n + ".json", "utf8")).abi;
const [fa, ra, ta] = await Promise.all(
  ["RoundFactory", "QuadraticFundingRound", "TestToken"].map(abi),
);
async function write(address, abi, functionName, args = [], account = owner) {
  const hash = await wallet.writeContract({
    account,
    address,
    abi,
    functionName,
    args,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  assert.equal(receipt.status, "success", functionName);
  return receipt;
}
async function rejected(address, abi, functionName, args, account = owner) {
  await assert.rejects(
    client.simulateContract({ address, abi, functionName, args, account }),
  );
}
async function advance(t) {
  const now = (await client.getBlock()).timestamp;
  if (t <= now) return;
  await client.request({
    method: "evm_setNextBlockTimestamp",
    params: [Number(t)],
  });
  await client.request({ method: "evm_mine", params: [] });
}
const read = (address, abi, functionName, args = []) =>
  client.readContract({ address, abi, functionName, args });
const now = (await client.getBlock()).timestamp,
  start = now + 60n,
  end = now + 120n,
  deadline = now + 600n;
const create = () =>
  write(d.factory, fa, "create", [
    d.token,
    d.gate,
    "ipfs://integration",
    now + 30n,
    start,
    end,
    30n,
    deadline,
    1n,
  ]);
const created = await create();
const event = parseEventLogs({
  abi: fa,
  logs: created.logs,
  eventName: "RoundCreated",
})[0];
const round = event.args.round,
  id = event.args.id;
const project = keccak256(stringToHex("integration project"));
await write(d.token, ta, "approve", [round, 1000n]);
await write(round, ra, "deposit", [1000n]);
await write(round, ra, "openRegistration");
await write(
  round,
  ra,
  "register",
  [project, accounts[1], "ipfs://integration-project"],
  accounts[1],
);
await write(round, ra, "approve", [project]);
await advance(start);
await write(round, ra, "open");
const rows = [];
for (const account of accounts.slice(1, 3)) {
  await write(d.token, ta, "transfer", [account, 100n]);
  await write(d.token, ta, "approve", [round, 100n], account);
  const amount = account === accounts[1] ? 25n : 75n;
  await write(
    round,
    ra,
    "contribute",
    [project, amount, d.credentials[account.toLowerCase()]],
    account,
  );
  rows.push({ project, contributor: account, amount: String(amount) });
}
await rejected(
  round,
  ra,
  "contribute",
  [project, 1n, "0x" + "00".repeat(32)],
  accounts[5],
);
await rejected(round, ra, "cancel", [], accounts[1]);
await advance(end);
await write(round, ra, "close");
const calc = calculate(rows, 1000n),
  leaves = [
    [
      "31337",
      round,
      String(id),
      project,
      accounts[1],
      "0",
      calc.projects[0].allocation,
    ],
  ];
const tree = distribute(leaves),
  snapshot = await client.getBlock();
const configHash = await read(round, ra, "configHash");
const manifest = {
  chainId: 31337,
  round,
  leaves,
  pool: "1000",
  proposedRoot: tree.root,
  snapshotBlock: String(snapshot.number),
  snapshotHash: snapshot.hash,
  configHash,
};
const manifestHash = keccak256(stringToHex(JSON.stringify(manifest)));
await rejected(
  round,
  ra,
  "propose",
  [tree.root, manifestHash, 1000n],
  accounts[1],
);
await write(round, ra, "propose", [tree.root, manifestHash, 1000n]);
await rejected(round, ra, "finalize", []);
assert.equal((await verifySnapshot(client, manifest)).verified, true);
const bad = { ...manifest, proposedRoot: "0x" + "11".repeat(32) };
assert.equal((await verifySnapshot(client, bad)).verified, false);
await advance((await read(round, ra, "proposedAt")) + 30n);
await write(round, ra, "finalize");
const entry = tree.entries[0];
await rejected(round, ra, "claim", [
  1n,
  project,
  accounts[1],
  1000n,
  entry.proof,
]);
await write(
  round,
  ra,
  "claim",
  [0n, project, accounts[1], 1000n, entry.proof],
  accounts[3],
);
await rejected(round, ra, "claim", [
  0n,
  project,
  accounts[1],
  1000n,
  entry.proof,
]);
await write(round, ra, "withdrawDirect", [project]);
assert.equal(await read(round, ra, "matchingClaimed"), 1000n);
assert.equal(await read(d.token, ta, "balanceOf", [round]), 0n);
await advance(deadline + 1n);
await write(round, ra, "complete");
assert.equal(await read(round, ra, "root"), tree.root);
console.log(
  "Local EAS, round lifecycle, independent verification and claims passed",
);

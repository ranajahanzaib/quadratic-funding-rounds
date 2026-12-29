import { calculate } from "@qf/matching-engine";
import { distribute } from "@qf/merkle-distribution";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodeAbiParameters,
  encodePacked,
  http,
  keccak256,
  parseEventLogs,
  stringToHex,
} from "viem";
const deploymentDir = process.env.QF_DEPLOYMENTS_DIR ?? "deployments";
await mkdir(deploymentDir, { recursive: true });
const rpc = process.env.QF_RPC_URL ?? "http://127.0.0.1:8545";
const transport = http(rpc);
const publicClient = createPublicClient({ transport });
if ((await publicClient.getChainId()) !== 31337)
  throw new Error("Seed requires local Anvil chain 31337");
const chain = defineChain({
  id: 31337,
  name: "Anvil",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
});
const wallet = createWalletClient({ chain, transport });
const accounts = await wallet.getAddresses();
if (accounts.length < 6)
  throw new Error("At least six unlocked Anvil accounts required");
const owner = accounts[0];
const artifact = async (n) =>
  JSON.parse(await readFile("contracts/artifacts/" + n + ".json", "utf8"));
const easArtifact = async (n) =>
  JSON.parse(
    await readFile(
      "contracts/node_modules/@ethereum-attestation-service/eas-contracts/artifacts/contracts/" +
        n +
        ".sol/" +
        n +
        ".json",
      "utf8",
    ),
  );
async function deploy(a, args = []) {
  const hash = await wallet.deployContract({
    account: owner,
    abi: a.abi,
    bytecode: a.bytecode,
    args,
  });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success" || !r.contractAddress)
    throw new Error("Deployment failed");
  return r.contractAddress;
}
async function write(address, abi, name, args = [], account = owner) {
  const hash = await wallet.writeContract({
    account,
    address,
    abi,
    functionName: name,
    args,
  });
  const r = await publicClient.waitForTransactionReceipt({ hash });
  if (r.status !== "success") throw new Error(name + " failed");
  return r;
}
const registryA = await easArtifact("SchemaRegistry"),
  easA = await easArtifact("EAS");
const registry = await deploy(registryA),
  eas = await deploy(easA, [registry]);
const schemaText = "bool eligible";
const schema = keccak256(
  encodePacked(
    ["string", "address", "bool"],
    [schemaText, "0x0000000000000000000000000000000000000000", true],
  ),
);
await write(registry, registryA.abi, "register", [
  schemaText,
  "0x0000000000000000000000000000000000000000",
  true,
]);
const credentials = {};
for (const [i, account] of accounts.slice(1, 5).entries()) {
  const r = await write(
    eas,
    easA.abi,
    "attest",
    [
      {
        schema,
        data: {
          recipient: account,
          expirationTime: 0n,
          revocable: true,
          refUID: "0x" + "00".repeat(32),
          data: encodeAbiParameters([{ type: "bool" }], [true]),
          value: 0n,
        },
      },
    ],
    i === 3 ? accounts[5] : owner,
  );
  const event = parseEventLogs({
    abi: easA.abi,
    logs: r.logs,
    eventName: "Attested",
  })[0];
  credentials[account.toLowerCase()] = event.args.uid;
}
const gateA = await artifact("AttestationGate"),
  tokenA = await artifact("TestToken"),
  factoryA = await artifact("RoundFactory"),
  roundA = await artifact("QuadraticFundingRound");
const gate = await deploy(gateA, [eas, schema, [owner, accounts[5]]]);
const token = await deploy(tokenA),
  factory = await deploy(factoryA);
const names = [
  "Community Library Digitization",
  "Open Transit Data",
  "Neighborhood Repair Collective",
  "Public Domain Archive",
  "Community Mesh Network",
  "Open Educational Resources",
  "Local Accessibility Mapping",
  "Citizen Science Water Monitoring",
  "Urban Tree Inventory",
  "Community Language Bank",
  "Open Civic Budget",
  "Public Mapping Lab",
];
const catalog = JSON.parse(
  await readFile("apps/web/public/demo/projects/index.json", "utf8"),
);
const rounds = [];
async function advance(t) {
  await publicClient.request({
    method: "evm_setNextBlockTimestamp",
    params: [Number(t)],
  });
  await publicClient.request({ method: "evm_mine", params: [] });
}
for (let k = 0; k < 3; k++) {
  const now = (await publicClient.getBlock()).timestamp;
  const reg = now + 300n,
    start = now + 600n,
    end = now + 3600n,
    deadline = now + 86400n;
  const created = await write(factory, factoryA.abi, "create", [
    token,
    gate,
    "ipfs://demo-round-" + k,
    reg,
    start,
    end,
    60n,
    deadline,
    1n,
  ]);
  const event = parseEventLogs({
    abi: factoryA.abi,
    logs: created.logs,
    eventName: "RoundCreated",
  })[0];
  const round = event.args.round;
  rounds.push(round);
  await write(token, tokenA.abi, "approve", [round, BigInt(10000 * (k + 1))]);
  await write(round, roundA.abi, "deposit", [BigInt(10000 * (k + 1))]);
  await write(round, roundA.abi, "openRegistration");
  const ids = [];
  for (let j = 0; j < 4; j++) {
    const account = accounts[1 + j],
      name = names[k * 4 + j],
      id = keccak256(stringToHex(name));
    ids.push(id);
    await write(
      round,
      roundA.abi,
      "register",
      [id, account, catalog[k * 4 + j].uri],
      account,
    );
    await write(round, roundA.abi, "approve", [id]);
  }
  await advance(start);
  await write(round, roundA.abi, "open");
  const rows = [];
  for (const account of accounts.slice(1, 5)) {
    await write(token, tokenA.abi, "transfer", [account, 1000n]);
    await write(token, tokenA.abi, "approve", [round, 1000n], account);
    for (let j = 0; j < 4; j++) {
      const contributorIndex = accounts.indexOf(account);
      if (j === 3 && contributorIndex !== 1) continue;
      const amount = BigInt((j + 1) * (contributorIndex + 1) * 5);
      await write(
        round,
        roundA.abi,
        "contribute",
        [ids[j], amount, credentials[account.toLowerCase()]],
        account,
      );
      rows.push({
        project: ids[j],
        contributor: account,
        amount: String(amount),
      });
    }
  }
  if (k === 2) break;
  if (k === 0) {
    await advance(end);
    await write(round, roundA.abi, "close");
    const pool = 10000n,
      result = calculate(rows, pool);
    const leaves = result.projects
      .filter((p) => BigInt(p.allocation) > 0n)
      .map((p, i) => [
        String(31337),
        round,
        String(k),
        p.project,
        accounts[1 + ids.indexOf(p.project)],
        String(i),
        p.allocation,
      ]);
    const tree = distribute(leaves);
    const snapshot = await publicClient.getBlock();
    const configHash = await publicClient.readContract({
      address: round,
      abi: roundA.abi,
      functionName: "configHash",
    });
    const bundle = {
      ...tree,
      leaves,
      contributions: rows,
      pool: String(pool),
      proposedRoot: tree.root,
      calculationVersion: result.version,
      datasetHash: result.datasetHash,
      chainId: 31337,
      round,
      snapshotBlock: snapshot.number.toString(),
      snapshotHash: snapshot.hash,
      configHash,
      totalMatchingAllocation: pool.toString(),
    };
    const manifest = keccak256(stringToHex(JSON.stringify(bundle)));
    await write(round, roundA.abi, "propose", [tree.root, manifest, pool]);
    await advance((await publicClient.getBlock()).timestamp + 61n);
    await write(round, roundA.abi, "finalize");
    const entry = tree.entries[0],
      l = entry.leaf;
    await write(round, roundA.abi, "claim", [
      BigInt(l[5]),
      l[3],
      l[4],
      BigInt(l[6]),
      entry.proof,
    ]);
    await writeFile(
      deploymentDir + "/local-manifest.json",
      JSON.stringify(bundle),
    );
    await advance(deadline + 1n);
    await write(round, roundA.abi, "complete");
  } else {
    await advance(end);
    await write(round, roundA.abi, "close");
    await write(round, roundA.abi, "propose", [
      "0x" + "11".repeat(32),
      "0x" + "22".repeat(32),
      0n,
    ]);
  }
}
const out = {
  chainId: 31337,
  factory,
  gate,
  token,
  eas,
  registry,
  schema,
  rounds,
  credentials,
  experimental: true,
};
await writeFile(deploymentDir + "/local.json", JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));

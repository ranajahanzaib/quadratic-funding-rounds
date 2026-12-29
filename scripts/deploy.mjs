import { readFile, writeFile } from "node:fs/promises";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  encodePacked,
  http,
  keccak256,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
const rpc = process.env.QF_RPC_URL,
  key = process.env.QF_DEPLOYER_KEY;
if (!rpc || !key)
  throw new Error(
    "Set QF_RPC_URL and QF_DEPLOYER_KEY in the process environment",
  );
const transport = http(rpc),
  client = createPublicClient({ transport }),
  id = await client.getChainId();
const networks = {
  11155111: {
    name: "Sepolia",
    eas: "0xC2679fBD37d54388Ce493F1DB75320D236e1815e",
    registry: "0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0",
  },
  84532: {
    name: "Base Sepolia",
    eas: "0x4200000000000000000000000000000000000021",
    registry: "0x4200000000000000000000000000000000000020",
  },
};
const network = networks[id];
if (!network) throw new Error("Only Sepolia and Base Sepolia are supported");
if (process.env.QF_EXPERIMENTAL_DEPLOY !== "yes")
  throw new Error(
    "Set QF_EXPERIMENTAL_DEPLOY=yes to deploy experimental contracts",
  );
if (
  !(await client.getCode({ address: network.eas })) ||
  !(await client.getCode({ address: network.registry }))
)
  throw new Error("EAS contracts unavailable");
const account = privateKeyToAccount(key);
const chain = defineChain({
  id,
  name: network.name,
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [rpc] } },
});
const wallet = createWalletClient({ account, chain, transport });
async function artifact(n) {
  return JSON.parse(
    await readFile("contracts/artifacts/" + n + ".json", "utf8"),
  );
}
async function deploy(n, args = []) {
  const a = await artifact(n);
  const hash = await wallet.deployContract({
    abi: a.abi,
    bytecode: a.bytecode,
    args,
  });
  const receipt = await client.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success" || !receipt.contractAddress)
    throw new Error(n + " deployment failed");
  return receipt.contractAddress;
}
const registryAbi = [
  {
    type: "function",
    name: "register",
    stateMutability: "nonpayable",
    inputs: [
      { type: "string", name: "schema" },
      { type: "address", name: "resolver" },
      { type: "bool", name: "revocable" },
    ],
    outputs: [{ type: "bytes32" }],
  },
];
const schemaText = "bool eligible",
  zero = "0x0000000000000000000000000000000000000000";
const schema = keccak256(
  encodePacked(["string", "address", "bool"], [schemaText, zero, true]),
);
const registryRead = [
  {
    type: "function",
    name: "getSchema",
    stateMutability: "view",
    inputs: [{ type: "bytes32" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "uid", type: "bytes32" },
          { name: "resolver", type: "address" },
          { name: "revocable", type: "bool" },
          { name: "schema", type: "string" },
        ],
      },
    ],
  },
];
const existing = await client.readContract({
  address: network.registry,
  abi: registryRead,
  functionName: "getSchema",
  args: [schema],
});
if (existing.uid !== schema) {
  const hash = await wallet.writeContract({
    address: network.registry,
    abi: registryAbi,
    functionName: "register",
    args: [schemaText, zero, true],
  });
  if ((await client.waitForTransactionReceipt({ hash })).status !== "success")
    throw new Error("Schema registration failed");
}
const factory = await deploy("RoundFactory"),
  token = await deploy("TestToken");
const gate = await deploy("AttestationGate", [
  network.eas,
  schema,
  [account.address],
]);
const manifest = {
  chainId: id,
  factory,
  token,
  gate,
  schema,
  eas: network.eas,
  registry: network.registry,
  experimental: true,
};
await writeFile(
  "deployments/" + id + ".json",
  JSON.stringify(manifest, null, 2),
);
console.log(manifest);

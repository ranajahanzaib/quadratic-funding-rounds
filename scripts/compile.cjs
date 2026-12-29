const fs = require("node:fs");
const solc = require("../contracts/node_modules/solc");
const sources = Object.fromEntries(
  ["QuadraticFundingRound.sol", "RoundFactory.sol", "TestToken.sol"].map(
    (f) => [f, { content: fs.readFileSync("contracts/src/" + f, "utf8") }],
  ),
);
const out = JSON.parse(
  solc.compile(
    JSON.stringify({
      language: "Solidity",
      sources,
      settings: {
        optimizer: { enabled: true, runs: 200 },
        viaIR: true,
        outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
      },
    }),
    {
      import: (p) => {
        try {
          return {
            contents: fs.readFileSync("contracts/node_modules/" + p, "utf8"),
          };
        } catch {
          return { error: "Missing " + p };
        }
      },
    },
  ),
);
for (const e of out.errors || []) console.error(e.formattedMessage);
if ((out.errors || []).some((e) => e.severity === "error")) process.exit(1);
fs.mkdirSync("packages/contract-abis/generated", { recursive: true });
for (const [file, contracts] of Object.entries(out.contracts))
  if (!file.includes("@"))
    for (const [name, c] of Object.entries(contracts)) {
      fs.writeFileSync(
        "packages/contract-abis/generated/" + name + ".json",
        JSON.stringify(c.abi, null, 2),
      );
      fs.mkdirSync("contracts/artifacts", { recursive: true });
      fs.writeFileSync(
        "contracts/artifacts/" + name + ".json",
        JSON.stringify({ abi: c.abi, bytecode: "0x" + c.evm.bytecode.object }),
      );
    }

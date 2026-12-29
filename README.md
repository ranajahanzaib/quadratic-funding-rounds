# Commons · Quadratic Funding Rounds

An experimental, open-source public goods funding workspace. Contracts and tooling target local Anvil, Ethereum Sepolia and Base Sepolia. **Unaudited. Do not use with real funds.**

![Commons community overview showing on-chain project contributions](docs/screenshots/overview.png)

The overview shows three locally seeded rounds and their funding activity. All screenshots use the Anvil demonstration chain.

## Features

- Create rounds, configure credential issuers and fund matching pools.
- Explore projects and contribute with EAS eligibility checks.
- Calculate deterministic quadratic allocations and publish Merkle commitments.
- Reconstruct and verify distributions, then claim committed payouts.

## Showcase

| Project directory                              | Matching simulator                               |
| ---------------------------------------------- | ------------------------------------------------ |
| [View projects](docs/screenshots/projects.png) | [View simulator](docs/screenshots/simulator.png) |

[View the distribution verifier](docs/screenshots/verification.png) with a published manifest checked against the local chain.

## Quick start

Install Node 22, pnpm 10.6.3 and Foundry 1.11.0. From the repository root:

```sh
pnpm install --frozen-lockfile
pnpm contracts:compile
anvil --port 8545
```

In another terminal:

```sh
pnpm seed
cp .env.example apps/web/.env.local
```

Set `QF_FACTORY` in `apps/web/.env.local` to the factory printed by the seed command. Start `pnpm dev` and visit http://localhost:3000. The seed deploys real EAS, a test token, policies and three rounds using unlocked Anvil accounts. It creates a completed distribution with claimed and outstanding allocations, an intentionally incorrect proposal, and an active contribution round. Twelve projects and two credential issuers are seeded. The local manifest and credential UIDs are written to `deployments/local*.json`. Use a local wallet connected to chain 31337 to interact. Do not use Anvil accounts on public networks.

Without configuration the workspace reports that a factory and RPC are required. The workspace reads the configured chain. Use `NEXT_PUBLIC_QF_CHAIN_ID` to select the wallet network. Set `QF_RPC_URL` and `QF_FROM_BLOCK` to a trusted RPC and a block at or before factory deployment. Historical state and logs are required.

See [Stack and project layout](docs/stack.md) for the pinned versions and package mapping.

## Architecture

```mermaid
flowchart LR
  UI[Next workspace] --> Wallet[Wallet / wagmi]
  Wallet --> Factory[Round factory]
  Factory --> Round[Funding round]
  Round --> Gate[Immutable credential gate]
  Gate --> EAS[EAS]
  Round --> Token[ERC-20]
  Round --> Logs[Chain events]
  Logs --> Index[Indexer / CLI]
  Index --> Math[Matching engine]
  Math --> Tree[Standard Merkle tree]
  Tree --> Verify[Independent verifier]
  Verify --> UI
```

Contracts live in `contracts/src`. Shared calculation, distribution, indexing and credential modules live in `packages`. The indexer persists block hashes and logs and rolls back divergent blocks. The chain is authoritative. The web app uses a server RPC for reads and the connected wallet for simulated and submitted transactions.

## Lifecycle and accounting

```mermaid
stateDiagram-v2
  Draft --> Registration
  Registration --> Contribution
  Contribution --> Closed
  Registration --> Closed: deadline passed
  Closed --> Proposed
  Proposed --> Proposed: replace and restart delay
  Proposed --> Finalized: verification delay elapsed
  Finalized --> Completed: claim deadline passed
  Draft --> Cancelled
  Registration --> Cancelled
```

The organizer approves registered projects and publishes roots. Anyone may open an eligible round, close it, finalize after the delay, or submit a valid claim. Transfers always go to the committed recipient. Token approvals and deposits are separate transactions. Direct contributions are paid to the project independently of matching. Cancellation is restricted to states before contributions; sponsors can reclaim deposits. After the claim deadline, sponsors can reclaim their proportional share of unused matching funds, rounded down; residual dust remains in the contract. If no root is finalized by the deadline, the matching pool is similarly refundable. Direct funds remain payable.

Only conventional ERC-20 tokens are supported. Incoming transfers check the balance delta. Rebasing, fee-on-transfer and other nonstandard tokens are excluded; outgoing behavior cannot be guaranteed by this check.

## Calculation specification: qf-fixed-v1

All amounts are integer token base units, independent of decimal display. Aggregate by lowercase project and contributor identifiers, discard zero rows, sort lexicographically by project then contributor, serialize the resulting objects as compact JSON with keys `project,contributor,amount`, and SHA-256 the UTF-8 bytes. Amounts are decimal strings.

For each aggregated amount `a`, compute `floor(sqrt(a × 10^36))` using integer Newton iteration. Square the sum of these roots and subtract `sum(a) × 10^36`; clamp negative results to zero. Divide the pool proportionally by total score using integer division. Distribute remaining base units by descending division remainder, breaking ties by ascending project identifier. If all scores are zero, leave the pool unallocated. No token calculation uses floating point.

## CLI example

Calculate allocations from the included fixture.

```sh
pnpm --silent qf matching calculate fixtures/matching.json --json
```

The [captured JSON output](docs/examples/matching-result.json) includes the canonical input, project scores and allocations.

## Distribution and verification

Leaves use OpenZeppelin Standard Merkle Tree encoding:

`(uint256 chainId,address round,uint256 roundId,bytes32 project,address recipient,uint256 index,uint256 amount)`.

The leaf is double hashed, and pairs are sorted before hashing. The contract binds claims to the chain and round and records redeemed indices. The manifest includes the root, leaves, proofs, calculation version, dataset hash, snapshot block and hash, and configuration hash.

```sh
QF_RPC_URL=http://127.0.0.1:8545 pnpm qf distribution verify deployments/local-manifest.json --json
pnpm qf distribution compare deployments/local-manifest.json --json
pnpm qf matching calculate input.json --json
pnpm qf matching verify input.json result.json --json
pnpm qf merkle generate leaves.json --json
pnpm qf merkle proof tree.json 0 --json
QF_RPC_URL=http://127.0.0.1:8545 pnpm qf round fetch ADDRESS
QF_RPC_URL=http://127.0.0.1:8545 pnpm qf contributions reconstruct ADDRESS index.json
QF_RPC_URL=http://127.0.0.1:8545 pnpm qf attestations inspect EAS_ADDRESS UID
pnpm qf distribution export manifest.json output.json
```

For matching input use `{"pool":"100","contributions":[{"project":"a","contributor":"x","amount":"10"}]}`. Merkle generation accepts `{"leaves":[...]}`. Commands emit JSON and exit nonzero on errors or mismatches. Chain verification reconstructs contribution events through the specified snapshot, checks its hash and configuration, checks project recipients and allocations, and compares the regenerated root to the current on-chain root. Offline comparison checks supplied data only. The browser verifier supports both modes.

**Trust model:** A proof proves inclusion, not correct calculation. The organizer can propose or replace roots; replacement restarts the verification delay. There is no on-chain challenge adjudication. Independent observers must inspect the publicly available manifest and act before finalization. The organizer can finalize an incorrect root. An RPC can omit or falsify data; compare independent providers and snapshot hashes. Manifest availability is the publisher's responsibility.

## Credentials

The immutable gate checks EAS UID, schema, recipient, trusted issuer, expiration, revocation and an ABI encoded `bool true` credential at contribution time. Later revocation does not rewrite recorded contributions. Attestations reduce Sybil risk only as far as the issuance policy supports; they do not establish unique humanity. Collusion and weak issuance can distort matching. A gate can be created through the factory and selected when creating a round.

Official testnet EAS addresses are listed in the [EAS deployment documentation](https://docs.attest.org/docs/quick--start/contracts). Sepolia uses EAS `0xC2679fBD37d54388Ce493F1DB75320D236e1815e` and registry `0x0a7E2Ff54e76B8E6659aedc9103FB21c038050D0`. Base Sepolia uses EAS `0x4200000000000000000000000000000000000021` and registry `0x4200000000000000000000000000000000000020`.

## Testnet deployment

Compile first. Supply `QF_RPC_URL` and `QF_DEPLOYER_KEY` through a secure process environment, and set `QF_EXPERIMENTAL_DEPLOY=yes`. Run `pnpm run deploy`. The script rejects other chain IDs, checks EAS code, registers the schema if needed, and deploys the factory, gate and test token. It writes a deployment manifest. Issue credentials through EAS using the registered schema and the trusted issuer. Configure the web environment from the manifest. Verify source using the explorer's standard JSON verification with the same compiler and optimization settings; Foundry configuration pins Solidity 0.8.39 with IR optimization. No mainnet deployment is provided.

## Verification and security

```sh
pnpm typecheck
pnpm test
pnpm contracts:compile
cd contracts
forge test
forge fmt --check
```

From the root, run `pnpm exec playwright install chromium` then `bash scripts/e2e-chain.sh` for responsive browser checks against an isolated Anvil chain. Run `bash scripts/ci-chain.sh` for the full local integration workflow. CI also runs Slither. The TypeScript fixture generator is `pnpm exec tsx scripts/fixture.ts`; Foundry verifies its proof. Foundry 1.11.0 and forge-std 1.18.0 are pinned; forge-std source is vendored from its release tag. Requested Solidity, OpenZeppelin, EAS, TypeScript and Merkle versions are pinned in the lockfile. No prerelease substitutions were needed.

Threats include malicious tokens, RPC manipulation, collusion, credential issuer compromise, misleading manifests, front-running and organizer control. Claims cannot redirect funds, and sensitive configuration is immutable. Time boundaries use block timestamps. Reentrancy guards and SafeERC20 protect token transfers. A compromised organizer can still approve projects or publish dishonest allocations. Review [SECURITY.md](.github/SECURITY.md) for reporting. Independent review is required before any real deployment.

## Limitations

The indexer stores local JSON and is intended for small rounds. RPC history limits and large datasets require a production indexing service. Browser wallet support requires an injected wallet. Demo credentials are valid only on the local chain. Testnet deployment and explorer verification require external credentials and have not been performed here.

## Attribution

The vendored forge-std sources retain their [MIT](contracts/lib/forge-std/LICENSE-MIT) and [Apache 2.0](contracts/lib/forge-std/LICENSE-APACHE) licenses. Other dependencies retain their respective licenses.

Report vulnerabilities privately through the [security policy](.github/SECURITY.md). Run `python3 scripts/check-secrets.py --history` to check for common credential formats before publishing changes.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development checks and contribution guidance. To recapture the showcase after starting the seeded local workspace, install Chromium with `pnpm exec playwright install chromium` and run `QF_SHOWCASE_MANIFEST=deployments/local-manifest.json node scripts/capture-showcase.mjs`. Set `QF_SHOWCASE_URL` if the workspace uses a different port.

## License & Custom Work

[![Hire me](https://img.shields.io/badge/Open%20to%20work-work%40withrana.com-brightgreen)](mailto:work@withrana.com) [![LinkedIn](https://img.shields.io/badge/LinkedIn-workwithrana-0A66C2?style=flat&logo=linkedin&logoColor=white)](https://www.linkedin.com/in/workwithrana)
[![Upwork](https://img.shields.io/badge/Upwork-Hire%20Me-14A800?style=flat&logo=upwork&logoColor=white)](https://www.upwork.com/freelancers/~01bbcf6edb91a8df5f)
[![Contra](https://img.shields.io/badge/Contra-Hire%20Me-000000?style=flat)](https://contra.com/ranajahanzaib/)

**License:** MIT, see [LICENSE](LICENSE). Free for personal, academic, and commercial use.

**Author:** Rana Jahanzaib

**Need this built for your stack?** Email me what you’re working on: work@withrana.com

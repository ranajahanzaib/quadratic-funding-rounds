# Stack and project layout

The requested versions are pinned in the workspace manifests, lockfile and Foundry configuration. The CI workflow installs Foundry 1.11.0 and verifies its release checksum. The repository includes forge-std 1.18.0 source.

| Component                        | Implementation                                                                          |
| -------------------------------- | --------------------------------------------------------------------------------------- |
| Solidity 0.8.39                  | `contracts/foundry.toml` and exact source pragmas                                       |
| OpenZeppelin Contracts 5.6.1     | `contracts/package.json`                                                                |
| EAS Contracts 1.9.0              | Local EAS artifacts and testnet EAS integration                                         |
| OpenZeppelin Merkle tree 1.0.8   | `packages/merkle-distribution`                                                          |
| TypeScript 7.1.2                 | Root workspace and strict TypeScript configurations                                     |
| Next.js 16.5.3 and React 19.3.1  | `apps/web`                                                                              |
| Tailwind CSS 4.3.5 and shadcn/ui | PostCSS integration, component configuration and customized components in `packages/ui` |
| viem 2.58.14 and wagmi 3.7.12    | Contract reads, transaction simulation and wallet connectivity                          |
| TanStack Query 5.108.9           | Query provider and cached workspace data                                                |
| Zod 4.6.7                        | Dataset and workspace response validation                                               |
| Recharts 3.11.3                  | Funding chart with an accessible data table                                             |
| pnpm 10.6.3                      | Workspace and frozen lockfile                                                           |
| Vitest and Playwright            | Matching tests and browser tests                                                        |
| Slither 0.11.6                   | CI static analysis, excluding dependency findings                                       |
| Anvil                            | Local chain and EAS seed workflow                                                       |
| GitHub Actions                   | `.github/workflows/ci.yml`                                                              |

The requested versions were checked against the npm registry and Foundry release tags. Next.js and React use the stable registry versions pinned in the lockfile. The chart uses numeric values for display only. Matching, allocation and token transfers use integer arithmetic.

## Packages

- `apps/web` contains the workspace and server routes.
- `contracts` contains Solidity contracts, Foundry tests and a deployment script.
- `packages/matching-engine` implements the versioned calculation.
- `packages/merkle-distribution` constructs standard trees and proofs.
- `packages/chain-indexer` stores events and verifies snapshots.
- `packages/attestations` reads EAS credentials.
- `packages/contract-abis` contains generated ABIs.
- `packages/shared` contains runtime schemas.
- `packages/ui` contains the shared customized component primitives.
- `scripts` contains the CLI, seed, deployment and ABI generation tools.

## Foundry deployment

The optional Foundry deployment entry point requires `QF_EAS`, `QF_SCHEMA` and `QF_ISSUER`. Run it from `contracts` with the appropriate RPC and a configured signer. It restricts deployments to Anvil, Sepolia and Base Sepolia. Register the schema before running the script. The TypeScript deployment tool also handles schema registration and writes a deployment manifest. See the README for its configuration.

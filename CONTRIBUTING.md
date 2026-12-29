# Contributing

Contributions to Commons are welcome. Read the [code of conduct](CODE_OF_CONDUCT.md) before participating.

## Development

Install Node.js 22, pnpm 10.6.3 and Foundry 1.11.0. Follow the [quick start](README.md#quick-start) to run the local application and Anvil chain.

Before submitting changes, run the relevant checks from the repository root.

```sh
pnpm install --frozen-lockfile
pnpm format:check
pnpm lint
pnpm typecheck
pnpm test
pnpm contracts:compile
bash scripts/ci-chain.sh
```

For browser checks, install Chromium with `pnpm exec playwright install chromium` and run `bash scripts/e2e-chain.sh`. Solidity tests run with `forge test` from `contracts/`.

## Submitting changes

Open an issue to discuss substantial changes. Submit a pull request describing the problem, the solution and the checks performed. Include tests for behavior changes and update documentation when behavior or setup changes. Use descriptive Conventional Commit messages.

Report vulnerabilities privately as described in the [security policy](.github/SECURITY.md). Never include credentials or private keys in issues, commits or pull requests.

## Credential checks

Run `python3 scripts/check-secrets.py --history` to check release files and reachable Git history for common credential formats. The check reports locations without printing values. It cannot detect every secret. Review changes manually and use your organization's secret scanner where available.

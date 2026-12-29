#!/usr/bin/env bash
set -euo pipefail
export QF_RPC_URL=http://127.0.0.1:18549
export QF_DEPLOYMENTS_DIR
QF_DEPLOYMENTS_DIR=$(mktemp -d)
anvil --port 18549 --silent >"$QF_DEPLOYMENTS_DIR/anvil.log" 2>&1 &
anvil_pid=$!
cleanup_chain() {
  kill "$anvil_pid" 2>/dev/null || true
  rm -rf "$QF_DEPLOYMENTS_DIR"
}
trap cleanup_chain EXIT
for attempt in {1..40}; do
  if cast chain-id --rpc-url "$QF_RPC_URL" >/dev/null 2>&1; then break; fi
  kill -0 "$anvil_pid"
  sleep 0.25
done
pnpm seed >/dev/null
pnpm exec tsx scripts/integration.mjs

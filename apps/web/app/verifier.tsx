"use client";
import { calculate } from "@qf/matching-engine";
import { useEffect, useState } from "react";
import {
  distribute,
  type Leaf,
} from "../../../packages/merkle-distribution/src";
type Manifest = {
  contributions: { project: string; contributor: string; amount: string }[];
  pool: string;
  leaves: Leaf[];
  proposedRoot: string;
};
export function Verifier() {
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [chainResult, setChainResult] = useState<Record<
    string,
    unknown
  > | null>(null);
  const [error, setError] = useState("");
  const [rounds, setRounds] = useState<
    { address: string; id: string; state: number }[]
  >([]);
  const [round, setRound] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    fetch("/api/rounds")
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d.rounds)) setRounds(d.rounds);
      })
      .catch(() => {});
  }, []);
  async function verifyRound() {
    setBusy(true);
    setError("");
    setChainResult(null);
    setResult(null);
    setManifest(null);
    try {
      const response = await fetch("/api/distribution", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ round }),
      });
      const generated = await response.json();
      if (!response.ok || generated.error)
        throw new Error(generated.error ?? "Reconstruction failed");
      const check = await fetch("/api/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(generated.manifest),
      });
      const report = await check.json();
      setManifest(generated.manifest);
      setChainResult(report);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function inspect(file: File) {
    setResult(null);
    setError("");
    setManifest(null);
    setChainResult(null);
    try {
      const data = JSON.parse(await file.text()) as Manifest;
      setManifest(data);
      if (
        !Array.isArray(data.contributions) ||
        !Array.isArray(data.leaves) ||
        !/^0x[0-9a-fA-F]{64}$/.test(data.proposedRoot)
      )
        throw new Error(
          "Manifest requires contributions, pool, leaves and proposedRoot",
        );
      const calc = calculate(data.contributions, BigInt(data.pool));
      const tree = distribute(data.leaves);
      const allocations = new Map(
        calc.projects.map((p) => [p.project, p.allocation]),
      );
      const differences = data.leaves.filter(
        (l) => allocations.get(l[3].toLowerCase()) !== l[6],
      );
      const missing = calc.projects.filter(
        (p) =>
          BigInt(p.allocation) > 0n &&
          !data.leaves.some((l) => l[3].toLowerCase() === p.project),
      );
      setResult({
        rootMatches:
          tree.root.toLowerCase() === data.proposedRoot.toLowerCase(),
        calculatedRoot: tree.root,
        proposedRoot: data.proposedRoot,
        datasetHash: calc.datasetHash,
        differences,
        missing,
        proofs: tree.entries,
      });
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <div className="panel">
      <h2>Recalculate a distribution</h2>
      <p>
        Import a manifest to compare allocations and regenerate the root. This
        checks the supplied inputs only; verify their snapshot and provenance
        against the chain independently.
      </p>
      <label>
        Round to verify
        <select value={round} onChange={(e) => setRound(e.target.value)}>
          <option value="">Select a round</option>
          {rounds.map((r) => (
            <option key={r.address} value={r.address}>
              Round {r.id}
            </option>
          ))}
        </select>
      </label>
      <button
        type="button"
        disabled={!round || busy}
        onClick={() => void verifyRound()}
      >
        {busy ? "Reconstructing…" : "Reconstruct and verify"}
      </button>
      <label>
        Manifest JSON
        <input
          type="file"
          accept=".json,application/json"
          onChange={(e) => {
            if (e.target.files?.[0]) void inspect(e.target.files[0]);
          }}
        />
      </label>
      {error && <p role="alert">{error}</p>}
      {manifest && (
        <button
          type="button"
          onClick={async () => {
            try {
              const res = await fetch("/api/verify", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(manifest),
              });
              setChainResult(await res.json());
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          Verify against configured chain
        </button>
      )}
      {chainResult && (
        <>
          <p role="status">
            {chainResult.verified === true
              ? "Chain snapshot and allocation verified."
              : "Chain verification failed or unavailable."}
          </p>
          {chainResult.manifestHashMatches === false && (
            <p role="status">
              The supplied manifest hash differs from the published hash. Root
              and allocation checks are reported separately.
            </p>
          )}
          <pre>{JSON.stringify(chainResult, null, 2)}</pre>
          <button type="button" onClick={() => exportReport(chainResult)}>
            Export chain report
          </button>
        </>
      )}
      {result && (
        <>
          <p role="status">
            {result.rootMatches &&
            !(result.differences as unknown[]).length &&
            !(result.missing as unknown[]).length
              ? "Supplied allocations and root match."
              : "Discrepancy detected."}
          </p>
          <pre>{JSON.stringify(result, null, 2)}</pre>
          <button
            type="button"
            onClick={() => {
              const a = document.createElement("a");
              a.href = URL.createObjectURL(
                new Blob([JSON.stringify(result, null, 2)], {
                  type: "application/json",
                }),
              );
              a.download = "verification.json";
              a.click();
              URL.revokeObjectURL(a.href);
            }}
          >
            Export report
          </button>
        </>
      )}
      <p className="muted">
        Merkle inclusion does not prove honest calculation. The organizer
        controls root publication; the delay permits public review.
      </p>
    </div>
  );
}

function exportReport(report: Record<string, unknown>) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = "verification.json";
  a.click();
  URL.revokeObjectURL(url);
}

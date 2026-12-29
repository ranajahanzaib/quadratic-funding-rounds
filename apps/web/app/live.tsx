"use client";
import { calculate } from "@qf/matching-engine";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import {
  createPublicClient,
  createWalletClient,
  custom,
  defineChain,
  encodeAbiParameters,
  parseAbi,
  parseEventLogs,
  type Abi,
  type Address,
  type Hex,
} from "viem";
import { z } from "zod";
import roundAbi from "../../../packages/contract-abis/generated/QuadraticFundingRound.json";
import factoryAbi from "../../../packages/contract-abis/generated/RoundFactory.json";
import {
  distribute,
  type Leaf,
} from "../../../packages/merkle-distribution/src";
import { FundingChart } from "./funding-chart";
import { ProjectExplorer, projectName } from "./project-explorer";
const easWriteAbi = parseAbi([
  "struct AttestationData { address recipient; uint64 expirationTime; bool revocable; bytes32 refUID; bytes data; uint256 value; }",
  "struct AttestationRequest { bytes32 schema; AttestationData data; }",
  "struct RevocationData { bytes32 uid; uint256 value; }",
  "struct RevocationRequest { bytes32 schema; RevocationData data; }",
  "function attest(AttestationRequest request) payable returns (bytes32)",
  "function revoke(RevocationRequest request) payable",
  "event Attested(address indexed recipient, address indexed attester, bytes32 uid, bytes32 indexed schemaUID)",
]);
type Round = {
  address: Address;
  id: string;
  organizer: Address;
  state: number;
  token: Address;
  gate: Address;
  start: string;
  end: string;
  registrationEnd: string;
  claimDeadline: string;
  matchingPool: string;
  directTotal: string;
  root: Hex;
  metadata: string;
  verificationPeriod: string;
  proposedAt: string;
  matchingClaimed: string;
  allocationTotal: string;
  manifestHash: Hex;
  minimum: string;
  history: {
    kind: string;
    args: Record<string, unknown>;
    block: string;
    transaction: Hex;
    logIndex: number;
  }[];
  activity: {
    contributor: Address;
    project: Hex;
    amount: string;
    block: string;
    transaction: Hex;
    logIndex: number;
  }[];
  policy: { schema: Hex; eas: Address; issuers: Address[] };
  projects: {
    id: Hex;
    recipient: Address;
    approved: boolean;
    direct: string;
    withdrawn: string;
    uri: string;
  }[];
};
const hexSchema = z.custom<Hex>(
  (v) => typeof v === "string" && /^0x[0-9a-fA-F]+$/.test(v),
);
const addressSchema = z.custom<Address>(
  (v) => typeof v === "string" && /^0x[0-9a-fA-F]{40}$/.test(v),
);
const units = z.string().regex(/^\d+$/);
const roundSchema = z.object({
  address: addressSchema,
  id: units,
  organizer: addressSchema,
  state: z.number().int().min(0).max(7),
  token: addressSchema,
  gate: addressSchema,
  start: units,
  end: units,
  registrationEnd: units,
  claimDeadline: units,
  matchingPool: units,
  directTotal: units,
  root: hexSchema,
  metadata: z.string(),
  verificationPeriod: units,
  proposedAt: units,
  matchingClaimed: units,
  allocationTotal: units,
  manifestHash: hexSchema,
  minimum: units,
  history: z.array(
    z.object({
      kind: z.string(),
      args: z.record(z.string(), z.unknown()),
      block: units,
      transaction: hexSchema,
      logIndex: z.number().int(),
    }),
  ),
  policy: z.object({
    schema: hexSchema,
    eas: addressSchema,
    issuers: z.array(addressSchema),
  }),
  projects: z.array(
    z.object({
      id: hexSchema,
      recipient: addressSchema,
      approved: z.boolean(),
      direct: units,
      withdrawn: units,
      uri: z.string(),
    }),
  ),
  activity: z.array(
    z.object({
      contributor: addressSchema,
      project: hexSchema,
      amount: units,
      block: units,
      transaction: hexSchema,
      logIndex: z.number().int(),
    }),
  ),
});
const workspaceSchema = z.object({
  target: addressSchema,
  chain: z.number().int(),
  rounds: z.array(roundSchema),
});
const states = [
  "Draft",
  "Registration",
  "Contribution",
  "Closed",
  "Proposed",
  "Finalized",
  "Completed",
  "Cancelled",
];
export function LiveWorkspace({
  view,
  wallet,
}: {
  view: string;
  wallet: string;
}) {
  const queryClient = useQueryClient();
  const [rounds, setRounds] = useState<Round[]>([]);
  const [status, setStatus] = useState("Loading chain data…");
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("");
  const [selected, setSelected] = useState<Address>();
  const [uid, setUid] = useState("");
  const [amount, setAmount] = useState("");
  const [project, setProject] = useState("");
  const [recipient, setRecipient] = useState("");
  const [uri, setUri] = useState("");
  const [root, setRoot] = useState("");
  const [manifest, setManifest] = useState("");
  const [total, setTotal] = useState("");
  const [bundle, setBundle] = useState<Record<string, unknown> | null>(null);
  const [proof, setProof] = useState("");
  const [claimEntries, setClaimEntries] = useState<
    ReturnType<typeof distribute>["entries"]
  >([]);
  const [index, setIndex] = useState("");
  const [target, setTarget] = useState<Address>();
  const load = useCallback(
    () =>
      queryClient
        .fetchQuery({
          queryKey: ["funding-rounds"],
          staleTime: 0,
          queryFn: async () => {
            const response = await fetch("/api/rounds");
            const data = await response.json();
            if (!response.ok || data.error)
              throw new Error(data.error ?? "Unable to load rounds");
            return workspaceSchema.parse(data);
          },
        })
        .then((d) => {
          setRounds(d.rounds);
          setTarget(d.target);
          setStatus("Connected · Chain " + d.chain);
        })
        .catch((e) => setStatus(String(e))),
    [queryClient],
  );
  useEffect(() => {
    void load();
  }, [load]);
  const r = rounds.find((x) => x.address === selected);
  async function send(
    name: string,
    args: unknown[],
    address?: Address,
    abi: Abi = roundAbi as Abi,
  ) {
    try {
      if (!wallet) throw new Error("Connect your wallet first");
      const provider = (
        window as unknown as { ethereum: Parameters<typeof custom>[0] }
      ).ethereum;
      if (!provider) throw new Error("Wallet unavailable");
      const walletClient = createWalletClient({ transport: custom(provider) });
      const chainId = await walletClient.getChainId();
      const expected = Number(process.env.NEXT_PUBLIC_QF_CHAIN_ID);
      if (
        ![31337, 11155111, 84532].includes(chainId) ||
        (expected && chainId !== expected)
      )
        throw new Error("Switch to the configured test network");
      const chain = defineChain({
        id: chainId,
        name: "Test network",
        nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
        rpcUrls: { default: { http: [] } },
      });
      const publicClient = createPublicClient({
        chain,
        transport: custom(provider),
      });
      const destination = address ?? r?.address ?? target;
      if (!destination)
        throw new Error("Select a round or configure a factory");
      const { request } = await publicClient.simulateContract({
        address: destination,
        abi,
        functionName: name,
        args,
        account: wallet as Address,
      });
      const hash = await walletClient.writeContract({ ...request, chain });
      setStatus("Waiting for confirmation: " + hash);
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      if (receipt.status !== "success") throw new Error("Transaction reverted");
      if (name === "attest") {
        const events = parseEventLogs({
          abi: easWriteAbi,
          logs: receipt.logs,
          eventName: "Attested",
        });
        const event = events[0];
        if (event && "uid" in event.args)
          setStatus(
            "Confirmed: " + hash + " · Credential " + String(event.args.uid),
          );
        else setStatus("Confirmed: " + hash);
      } else setStatus("Confirmed: " + hash);
      await load();
    } catch (e) {
      setStatus(String(e));
    }
  }
  const hex = (s: string) => {
    if (!/^0x[0-9a-fA-F]{64}$/.test(s)) throw new Error("Expected bytes32");
    return s as Hex;
  };
  const act = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      setStatus(String(e));
    }
  };
  return (
    <div className="panel">
      {view === "Overview" && (
        <div className="stats">
          {[
            ["Rounds", rounds.length],
            [
              "Projects",
              rounds.reduce(
                (n, x) => n + x.projects.filter((p) => p.approved).length,
                0,
              ),
            ],
            [
              "Matching pool",
              rounds
                .reduce((n, x) => n + BigInt(x.matchingPool), 0n)
                .toString(),
            ],
            [
              "Direct funding",
              rounds.reduce((n, x) => n + BigInt(x.directTotal), 0n).toString(),
            ],
          ].map(([label, value]) => (
            <article key={label}>
              <span className="stat-label">{label}</span>
              <strong>{value}</strong>
              <small>On chain</small>
            </article>
          ))}
        </div>
      )}
      <p role="status" aria-label="Workspace activity">
        {status}
      </p>
      {view === "Overview" &&
        rounds.some((x) => x.activity?.length > 0) &&
        (() => {
          const featured = rounds.find((x) => x.activity?.length > 0);
          if (!featured) return null;
          return (
            <section className="panel">
              <div className="eyebrow">ROUND {featured.id} / FUNDING</div>
              <h2>Project contributions</h2>
              <FundingChart projects={featured.projects} />
              <button
                type="button"
                onClick={() => setSelected(featured.address)}
              >
                Inspect round
              </button>
              <h2>Recent contributions</h2>
              <table>
                <thead>
                  <tr>
                    <th>Contributor</th>
                    <th>Amount</th>
                    <th>Block</th>
                  </tr>
                </thead>
                <tbody>
                  {[...featured.activity]
                    .reverse()
                    .slice(0, 5)
                    .map((a) => (
                      <tr key={a.transaction + ":" + a.logIndex}>
                        <td>{a.contributor.slice(0, 10)}…</td>
                        <td>{a.amount}</td>
                        <td>{a.block}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </section>
          );
        })()}

      {["Funding Rounds", "Overview"].includes(view) && (
        <>
          <label>
            Search rounds
            <input value={search} onChange={(e) => setSearch(e.target.value)} />
          </label>
          <label>
            State filter
            <select value={filter} onChange={(e) => setFilter(e.target.value)}>
              <option value="">All states</option>
              {states.map((s, i) => (
                <option key={s} value={i}>
                  {s}
                </option>
              ))}
            </select>
          </label>
          <div className="roundgrid">
            {rounds
              .filter(
                (x) =>
                  (!filter || String(x.state) === filter) &&
                  ("round " + x.id).includes(search.toLowerCase()),
              )
              .map((x) => (
                <button
                  type="button"
                  key={x.address}
                  onClick={() => setSelected(x.address)}
                >
                  <small>ROUND {x.id}</small>
                  <strong>{states[x.state]}</strong>
                  <span>
                    {x.projects.length} projects · {x.matchingPool} matching
                    units
                  </span>
                </button>
              ))}
          </div>
        </>
      )}
      {view === "Projects" && (
        <ProjectExplorer
          rounds={rounds}
          selectedRound={selected}
          selectedProject={project}
          onSelect={(round, id) => {
            setSelected(round);
            setProject(id);
          }}
        />
      )}
      {view !== "Projects" && (
        <label>
          Round
          <select
            value={selected ?? ""}
            onChange={(e) => setSelected(e.target.value as Address)}
          >
            <option value="">Select a round</option>
            {rounds.map((x) => (
              <option key={x.address} value={x.address}>
                Round {x.id} · {states[x.state]}
              </option>
            ))}
          </select>
        </label>
      )}
      {view === "Attestation Policies" && (
        <>
          <h2>Credential policy</h2>
          {r && (
            <>
              <p>EAS: {r.policy.eas}</p>
              <p>Schema: {r.policy.schema}</p>
              <p>Trusted issuers: {r.policy.issuers.join(", ")}</p>
              <p>Required data: ABI encoded bool true.</p>
            </>
          )}
          {r && (
            <CredentialActions policy={r.policy} wallet={wallet} send={send} />
          )}
          <GateCreate target={target} send={send} />
        </>
      )}
      {r && (
        <>
          <h2>Round {r.id}</h2>
          <p>
            {states[r.state]} · {r.address}
          </p>
          <p>
            Matching pool: {r.matchingPool} base units · Direct: {r.directTotal}{" "}
            base units
          </p>
          <div className="round-facts">
            <p>
              Organizer <code>{r.organizer}</code>
            </p>
            <p>
              Registration ends {formatTime(r.registrationEnd)} · Contributions{" "}
              {formatTime(r.start)} to {formatTime(r.end)}
            </p>
            <p>
              Claim deadline {formatTime(r.claimDeadline)} · Minimum {r.minimum}{" "}
              base units
            </p>
            <p>
              Token <code>{r.token}</code> · Gate <code>{r.gate}</code>
            </p>
            <p>
              Credential schema <code>{r.policy.schema}</code>
            </p>
            {["Proposed", "Finalized", "Completed"].includes(
              states[r.state],
            ) && (
              <p>
                Root <code>{r.root}</code> · Verification period{" "}
                {r.verificationPeriod} seconds
              </p>
            )}
          </div>
          {view !== "Projects" &&
            r.projects.map((p) => (
              <button
                type="button"
                className="row"
                key={p.id}
                onClick={() => setProject(p.id)}
              >
                {projectName(p.uri) || p.id} ·{" "}
                {p.approved ? "Approved" : "Pending"} · {p.direct} units
              </button>
            ))}
          <label>
            Project ID (bytes32)
            <input
              value={project}
              onChange={(e) => setProject(e.target.value)}
            />
          </label>
          {view === "Manage Rounds" && (
            <>
              <label>
                Recipient wallet
                <input
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                />
              </label>
              <label>
                Project metadata URI
                <input value={uri} onChange={(e) => setUri(e.target.value)} />
              </label>
              <button
                type="button"
                onClick={() =>
                  act(
                    () => void send("register", [hex(project), recipient, uri]),
                  )
                }
              >
                Register from wallet
              </button>
              <button
                type="button"
                onClick={() => act(() => void send("approve", [hex(project)]))}
              >
                Approve project
              </button>
              {["openRegistration", "open", "close", "cancel"].map((f) => (
                <button type="button" key={f} onClick={() => void send(f, [])}>
                  {f}
                </button>
              ))}
              <label>
                Deposit amount (base units)
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  act(
                    () =>
                      void send(
                        "approve",
                        [r.address, BigInt(amount)],
                        r.token,
                        [
                          {
                            type: "function",
                            name: "approve",
                            stateMutability: "nonpayable",
                            inputs: [
                              { type: "address", name: "spender" },
                              { type: "uint256", name: "amount" },
                            ],
                            outputs: [{ type: "bool" }],
                          },
                        ],
                      ),
                  )
                }
              >
                Approve token
              </button>
              <button
                type="button"
                onClick={() =>
                  act(() => void send("deposit", [BigInt(amount)]))
                }
              >
                Deposit
              </button>
            </>
          )}
          {view === "Distribution Management" && (
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    setStatus("Reconstructing confirmed contributions…");
                    const response = await fetch("/api/distribution", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ round: r.address }),
                    });
                    const data = await response.json();
                    if (!response.ok || data.error)
                      throw new Error(data.error ?? "Calculation failed");
                    setBundle(data.manifest);
                    setRoot(data.manifest.proposedRoot);
                    setManifest(data.manifestHash);
                    setTotal(data.manifest.totalMatchingAllocation);
                    setStatus(
                      "Distribution calculated. Review and publish the manifest before proposing.",
                    );
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
              >
                Reconstruct and calculate
              </button>
              {bundle && (
                <button
                  type="button"
                  onClick={() => {
                    const url = URL.createObjectURL(
                      new Blob([JSON.stringify(bundle)], {
                        type: "application/json",
                      }),
                    );
                    const a = document.createElement("a");
                    a.href = url;
                    a.download = "distribution-manifest.json";
                    a.click();
                    URL.revokeObjectURL(url);
                  }}
                >
                  Download manifest
                </button>
              )}
              <label>
                Root
                <input value={root} onChange={(e) => setRoot(e.target.value)} />
              </label>
              <label>
                Manifest hash
                <input
                  value={manifest}
                  onChange={(e) => setManifest(e.target.value)}
                />
              </label>
              <label>
                Allocation total
                <input
                  value={total}
                  onChange={(e) => setTotal(e.target.value)}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  act(
                    () =>
                      void send("propose", [
                        hex(root),
                        hex(manifest),
                        BigInt(total),
                      ]),
                  )
                }
              >
                Propose root
              </button>
              <button type="button" onClick={() => void send("finalize", [])}>
                Finalize
              </button>
            </>
          )}
          {view === "Claims" && (
            <>
              <section className="panel">
                <h2>Distribution accounting</h2>
                <p>
                  {states[r.state]} · Claim deadline{" "}
                  {formatTime(r.claimDeadline)}
                </p>
                <p>
                  Committed {r.allocationTotal} · Claimed {r.matchingClaimed} ·
                  Outstanding{" "}
                  {(
                    BigInt(r.allocationTotal) - BigInt(r.matchingClaimed)
                  ).toString()}{" "}
                  base units
                </p>
                <p>
                  Direct funding paid{" "}
                  {r.projects
                    .reduce((s, p) => s + BigInt(p.withdrawn), 0n)
                    .toString()}{" "}
                  of {r.directTotal} base units
                </p>
                <h3>Refund history</h3>
                {!r.history.some(
                  (h) => h.kind === "Refunded" || h.kind === "SponsorRefunded",
                ) && <p>No refunds recorded.</p>}
                <ul>
                  {r.history
                    .filter(
                      (h) =>
                        h.kind === "Refunded" || h.kind === "SponsorRefunded",
                    )
                    .map((h) => (
                      <li key={h.transaction + ":" + h.logIndex}>
                        {String(h.args.sponsor ?? h.args.contributor)} ·{" "}
                        {String(h.args.amount)} base units · Block {h.block}
                      </li>
                    ))}
                </ul>
                <h3>Claim history</h3>
                {!r.history.some((h) => h.kind === "MatchingClaimed") && (
                  <p>No matching claims recorded.</p>
                )}
                <table>
                  <thead>
                    <tr>
                      <th>Project</th>
                      <th>Recipient</th>
                      <th>Amount</th>
                      <th>Block</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.history
                      .filter((h) => h.kind === "MatchingClaimed")
                      .map((h) => (
                        <tr key={h.transaction + ":" + h.logIndex}>
                          <td>{String(h.args.project)}</td>
                          <td>{String(h.args.recipient)}</td>
                          <td>{String(h.args.amount)}</td>
                          <td>{h.block}</td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </section>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const response = await fetch("/api/distribution", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ round: r.address }),
                    });
                    const data = await response.json();
                    if (!response.ok)
                      throw new Error(data.error ?? "Reconstruction failed");
                    const tree = distribute(data.manifest.leaves as Leaf[]);
                    if (tree.root.toLowerCase() !== r.root.toLowerCase())
                      throw new Error(
                        "Reconstructed allocation differs from the committed root",
                      );
                    setClaimEntries(tree.entries);
                    setStatus("Reconstructed proofs match the committed root");
                  } catch (error) {
                    setClaimEntries([]);
                    setStatus(String(error));
                  }
                }}
              >
                Reconstruct committed proofs
              </button>
              <label>
                Import distribution manifest
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={async (e) => {
                    try {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const data = JSON.parse(await file.text()) as {
                        leaves: Leaf[];
                      };
                      const tree = distribute(data.leaves);
                      if (
                        tree.root.toLowerCase() !== r.root.toLowerCase() ||
                        tree.entries.some(
                          (x) =>
                            x.leaf[1].toLowerCase() !== r.address.toLowerCase(),
                        )
                      )
                        throw new Error(
                          "Manifest does not match this round root",
                        );
                      setClaimEntries(tree.entries);
                      setStatus("Proofs match the committed root");
                    } catch (error) {
                      setClaimEntries([]);
                      setStatus(String(error));
                    }
                  }}
                />
              </label>
              {claimEntries
                .filter(
                  (x) => x.leaf[1].toLowerCase() === r.address.toLowerCase(),
                )
                .map((x) => (
                  <button
                    type="button"
                    className="row"
                    key={x.leaf[5]}
                    disabled={r.history.some(
                      (h) =>
                        h.kind === "MatchingClaimed" &&
                        String(h.args.index) === x.leaf[5],
                    )}
                    onClick={() => {
                      setProject(x.leaf[3]);
                      setRecipient(x.leaf[4]);
                      setIndex(x.leaf[5]);
                      setAmount(x.leaf[6]);
                      setProof(JSON.stringify(x.proof));
                    }}
                  >
                    Load claim {x.leaf[5]} · {x.leaf[6]} units
                  </button>
                ))}
              <label>
                Recipient
                <input
                  value={recipient}
                  onChange={(e) => setRecipient(e.target.value)}
                />
              </label>
              <label>
                Claim index
                <input
                  value={index}
                  onChange={(e) => setIndex(e.target.value)}
                />
              </label>
              <label>
                Allocation
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <label>
                Proof (JSON array)
                <input
                  value={proof}
                  onChange={(e) => setProof(e.target.value)}
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  act(
                    () =>
                      void send("claim", [
                        BigInt(index),
                        hex(project),
                        recipient,
                        BigInt(amount),
                        JSON.parse(proof),
                      ]),
                  )
                }
              >
                Submit claim
              </button>
              <button
                type="button"
                onClick={() =>
                  act(() => void send("withdrawDirect", [hex(project)]))
                }
              >
                Pay direct contributions
              </button>
              <button
                type="button"
                onClick={() => act(() => void send("refund", [hex(project)]))}
              >
                Refund contribution
              </button>
              <button
                type="button"
                onClick={() => void send("refundSponsor", [])}
              >
                Refund cancelled deposit
              </button>
              <button
                type="button"
                onClick={() => void send("refundUnused", [])}
              >
                Refund unused matching deposit
              </button>
              <button type="button" onClick={() => void send("complete", [])}>
                Complete round
              </button>
            </>
          )}
          {["Overview", "Funding Rounds", "Projects"].includes(view) && (
            <>
              <label>
                Amount (base units)
                <input
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </label>
              <MatchingImpact
                round={r}
                project={project}
                wallet={wallet}
                amount={amount}
              />
              <label>
                Credential UID
                <input value={uid} onChange={(e) => setUid(e.target.value)} />
              </label>
              <button
                type="button"
                onClick={() =>
                  act(
                    () =>
                      void send(
                        "approve",
                        [r.address, BigInt(amount)],
                        r.token,
                        [
                          {
                            type: "function",
                            name: "approve",
                            stateMutability: "nonpayable",
                            inputs: [
                              { type: "address", name: "spender" },
                              { type: "uint256", name: "amount" },
                            ],
                            outputs: [{ type: "bool" }],
                          },
                        ],
                      ),
                  )
                }
              >
                Approve token
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const provider = (
                      window as unknown as {
                        ethereum: Parameters<typeof custom>[0];
                      }
                    ).ethereum;
                    if (!wallet || !provider)
                      throw new Error("Connect a wallet");
                    const c = createPublicClient({
                      transport: custom(provider),
                    });
                    const [eligible, balance] = await Promise.all([
                      c.readContract({
                        address: r.gate,
                        abi: [
                          {
                            type: "function",
                            name: "eligible",
                            stateMutability: "view",
                            inputs: [{ type: "bytes32" }, { type: "address" }],
                            outputs: [{ type: "bool" }],
                          },
                        ],
                        functionName: "eligible",
                        args: [hex(uid), wallet as Address],
                      }),
                      c.readContract({
                        address: r.token,
                        abi: [
                          {
                            type: "function",
                            name: "balanceOf",
                            stateMutability: "view",
                            inputs: [{ type: "address" }],
                            outputs: [{ type: "uint256" }],
                          },
                        ],
                        functionName: "balanceOf",
                        args: [wallet as Address],
                      }),
                    ]);
                    setStatus(
                      (eligible ? "Eligible" : "Ineligible") +
                        " · Balance: " +
                        balance.toString() +
                        " base units",
                    );
                  } catch (e) {
                    setStatus(String(e));
                  }
                }}
              >
                Check eligibility and balance
              </button>
              <button
                type="button"
                onClick={() =>
                  act(
                    () =>
                      void send("contribute", [
                        hex(project),
                        BigInt(amount),
                        hex(uid),
                      ]),
                  )
                }
              >
                Simulate and contribute
              </button>
            </>
          )}
        </>
      )}
      {!selected && view === "Manage Rounds" && target && (
        <CreateRound target={target} send={send} />
      )}
      <p className="muted">
        Organizer actions are enforced by the contract. Matching roots require
        independent verification.
      </p>
    </div>
  );
}
function GateCreate({
  target,
  send,
}: {
  target?: Address;
  send: (
    name: string,
    args: unknown[],
    address?: Address,
    abi?: Abi,
  ) => Promise<void>;
}) {
  const [eas, setEas] = useState("");
  const [schema, setSchema] = useState("");
  const [issuers, setIssuers] = useState("");
  return (
    <>
      <h2>Create immutable policy</h2>
      <label>
        EAS address
        <input value={eas} onChange={(e) => setEas(e.target.value)} />
      </label>
      <label>
        Schema UID
        <input value={schema} onChange={(e) => setSchema(e.target.value)} />
      </label>
      <label>
        Issuer addresses, comma separated
        <input value={issuers} onChange={(e) => setIssuers(e.target.value)} />
      </label>
      <button
        type="button"
        disabled={!target}
        onClick={() =>
          void send(
            "createGate",
            [eas, schema, issuers.split(",").map((x) => x.trim())],
            target,
            factoryAbi as Abi,
          )
        }
      >
        Deploy policy
      </button>
    </>
  );
}
function CreateRound({
  target,
  send,
}: {
  target: Address;
  send: (
    name: string,
    args: unknown[],
    address?: Address,
    abi?: Abi,
  ) => Promise<void>;
}) {
  const [fields, setFields] = useState<Record<string, string>>({});
  const names = [
    "Token address",
    "Gate address",
    "Metadata URI",
    "Registration end (Unix seconds)",
    "Start",
    "End",
    "Verification seconds",
    "Claim deadline",
    "Minimum base units",
  ];
  return (
    <>
      <h2>Create round</h2>
      {names.map((n) => (
        <label key={n}>
          {n}
          <input
            value={fields[n] ?? ""}
            onChange={(e) => setFields({ ...fields, [n]: e.target.value })}
          />
        </label>
      ))}
      <button
        type="button"
        onClick={() => {
          try {
            void send(
              "create",
              [
                fields[names[0]],
                fields[names[1]],
                fields[names[2]],
                ...names.slice(3).map((n) => BigInt(fields[n])),
              ],
              target,
              factoryAbi as Abi,
            );
          } catch {}
        }}
      >
        Create round
      </button>
    </>
  );
}

function formatTime(seconds: string) {
  const date = new Date(Number(BigInt(seconds) * 1000n));
  return Number.isNaN(date.getTime())
    ? seconds
    : date.toISOString().replace("T", " ").replace(".000Z", " UTC");
}

function CredentialActions({
  policy,
  wallet,
  send,
}: {
  policy: Round["policy"];
  wallet: string;
  send: (
    name: string,
    args: unknown[],
    address?: Address,
    abi?: Abi,
  ) => Promise<void>;
}) {
  const [recipient, setRecipient] = useState("");
  const [uid, setUid] = useState("");
  const [expiration, setExpiration] = useState("0");
  const [error, setError] = useState("");
  const trusted = policy.issuers.some(
    (a) => a.toLowerCase() === wallet.toLowerCase(),
  );
  return (
    <section className="panel">
      <h2>Issue or revoke credentials</h2>
      <p>
        Only a trusted issuer can create credentials accepted by this round.
      </p>
      {!trusted && (
        <p role="status">
          Connect a trusted issuer wallet to use these controls.
        </p>
      )}
      <label>
        Recipient address
        <input
          value={recipient}
          onChange={(e) => setRecipient(e.target.value)}
        />
      </label>
      <label>
        Expiration Unix seconds, or 0 for none
        <input
          value={expiration}
          onChange={(e) => setExpiration(e.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={!trusted}
        onClick={() => {
          try {
            setError("");
            void send(
              "attest",
              [
                {
                  schema: policy.schema,
                  data: {
                    recipient,
                    expirationTime: BigInt(expiration),
                    revocable: true,
                    refUID: "0x" + "00".repeat(32),
                    data: encodeAbiParameters([{ type: "bool" }], [true]),
                    value: 0n,
                  },
                },
              ],
              policy.eas,
              easWriteAbi,
            );
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        Issue credential
      </button>
      <label>
        Credential UID to revoke
        <input value={uid} onChange={(e) => setUid(e.target.value)} />
      </label>
      <button
        type="button"
        disabled={!trusted}
        onClick={() =>
          void send(
            "revoke",
            [{ schema: policy.schema, data: { uid, value: 0n } }],
            policy.eas,
            easWriteAbi,
          )
        }
      >
        Revoke credential
      </button>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function MatchingImpact({
  round,
  project,
  wallet,
  amount,
}: {
  round: Round;
  project: string;
  wallet?: string;
  amount: string;
}) {
  if (!wallet || !project || !/^\d+$/.test(amount) || BigInt(amount) <= 0n)
    return (
      <p className="muted">
        Connect a wallet and enter an amount to estimate matching impact.
      </p>
    );
  const inputs = round.activity.map((a) => ({
    project: a.project,
    contributor: a.contributor,
    amount: a.amount,
  }));
  const allocation = (
    rows: { project: string; contributor: string; amount: string }[],
  ) =>
    BigInt(
      calculate(rows, BigInt(round.matchingPool)).projects.find(
        (p) => p.project === project.toLowerCase(),
      )?.allocation ?? "0",
    );
  const before = allocation(inputs);
  const after = allocation([
    ...inputs,
    { project, contributor: wallet as Address, amount },
  ]);
  return (
    <p className="muted" aria-live="polite">
      Estimated matching for this project · {before.toString()} →{" "}
      {after.toString()} base units. Final allocation depends on all
      contributions.
    </p>
  );
}

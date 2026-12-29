"use client";
import { calculate } from "@qf/matching-engine";
import { Button } from "@qf/ui/button";
import { useState } from "react";
import { injected, useAccount, useConnect, useSwitchChain } from "wagmi";
import { LiveWorkspace } from "./live";
import { Verifier } from "./verifier";

const nav = [
  "Overview",
  "Funding Rounds",
  "Projects",
  "Matching Simulator",
  "Distribution Verifier",
  "Claims",
  "Manage Rounds",
  "Attestation Policies",
  "Distribution Management",
];
export default function Page() {
  const [view, setView] = useState("Overview");
  const [collapsed, setCollapsed] = useState(false);
  const [pool, setPool] = useState(10000);
  const [count, setCount] = useState(20);
  const [amount, setAmount] = useState(10);
  const [otherCount, setOtherCount] = useState(1);
  const { address, chainId } = useAccount();
  const { connectAsync } = useConnect();
  const { switchChainAsync } = useSwitchChain();
  const wallet = address ?? "";
  const [error, setError] = useState("");
  const rows = Array.from({ length: count }, (_, i) => ({
    project: "library",
    contributor: String(i),
    amount: String(amount),
  }));
  for (let i = 0; i < otherCount; i++)
    rows.push({
      project: "transit",
      contributor: "other" + i,
      amount: String(Math.max(1, Math.floor((amount * count) / otherCount))),
    });
  const result = calculate(rows, BigInt(pool));
  async function connect() {
    try {
      await connectAsync({ connector: injected() });
    } catch (e) {
      setError(String(e));
    }
  }
  async function switchNetwork() {
    try {
      await switchChainAsync({
        chainId: Number(process.env.NEXT_PUBLIC_QF_CHAIN_ID) || 11155111,
      });
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <div className={"shell" + (collapsed ? " collapsed" : "")}>
      <aside>
        <div className="brand">
          <span className="mark">◈</span> Commons <small>FUNDING OS</small>
        </div>
        <button
          type="button"
          className="collapse"
          aria-label={collapsed ? "Expand navigation" : "Collapse navigation"}
          aria-expanded={!collapsed}
          onClick={() => setCollapsed(!collapsed)}
        >
          {collapsed ? "»" : "«"}
        </button>
        <nav aria-label="Workspace">
          {nav.map((n, i) => (
            <div key={n}>
              {i === 6 && <p className="section">ORGANIZER</p>}
              <button
                type="button"
                className={view === n ? "active" : ""}
                onClick={() => {
                  setView(n);
                }}
              >
                <span aria-hidden>
                  {["▦", "◫", "◇", "◷", "◎", "▤", "▣", "♧", "≋"][i]}
                </span>
                <span className="navlabel">{n}</span>
              </button>
            </div>
          ))}
        </nav>
        <div className="asidefoot">◉ &nbsp; Experimental workspace</div>
      </aside>
      <main>
        <header>
          <div>
            Workspace <span className="muted"> / {view}</span>
          </div>
          <div className="headeractions">
            {wallet &&
              chainId !==
                Number(process.env.NEXT_PUBLIC_QF_CHAIN_ID || 11155111) && (
                <button type="button" onClick={switchNetwork}>
                  Switch network
                </button>
              )}
            <Button onClick={connect}>
              {wallet ? wallet.slice(0, 8) + "…" : "Connect wallet"}
            </Button>
          </div>
        </header>
        <section className="content">
          <div className="eyebrow">COMMONS / {view.toUpperCase()}</div>
          <h1>{view === "Overview" ? "Community overview" : view}</h1>
          <p className="muted">
            {view === "Overview"
              ? "A workspace for transparent public goods funding."
              : "Explore the " + view.toLowerCase() + " workspace."}
          </p>
          {error && (
            <p role="alert">
              {error}{" "}
              <button type="button" onClick={() => setError("")}>
                Dismiss
              </button>
            </p>
          )}
          {!["Matching Simulator", "Distribution Verifier"].includes(view) && (
            <LiveWorkspace view={view} wallet={wallet} />
          )}
          {view === "Distribution Verifier" && <Verifier />}
          {view === "Matching Simulator" && (
            <div className="panel">
              <h2>Explore matching</h2>
              <label>
                Matching pool (base units)
                <input
                  type="number"
                  min="0"
                  max="1000000000"
                  value={pool}
                  onChange={(e) =>
                    setPool(
                      Math.max(
                        0,
                        Math.min(1e9, Math.floor(Number(e.target.value) || 0)),
                      ),
                    )
                  }
                />
              </label>
              <label>
                Library contributors: {count}
                <input
                  type="range"
                  min="1"
                  max="200"
                  value={count}
                  onChange={(e) => setCount(+e.target.value)}
                />
              </label>
              <label>
                Contribution per wallet
                <input
                  type="number"
                  min="1"
                  max="1000000"
                  value={amount}
                  onChange={(e) =>
                    setAmount(
                      Math.max(
                        1,
                        Math.min(1e6, Math.floor(+e.target.value || 1)),
                      ),
                    )
                  }
                />
              </label>
              <label>
                Transit contributors: {otherCount}
                <input
                  type="range"
                  min="1"
                  max="200"
                  value={otherCount}
                  onChange={(e) => setOtherCount(+e.target.value)}
                />
              </label>
              <p className="muted">
                Transit divides the library total among its contributors,
                rounded down per wallet.
              </p>
              {result.projects.map((p) => (
                <div className="barrow" key={p.project}>
                  <span>{p.project}</span>
                  <div className="track">
                    <div
                      style={{
                        width: pool
                          ? Number(
                              (BigInt(p.allocation) * 100n) / BigInt(pool),
                            ) + "%"
                          : "0%",
                      }}
                    />
                  </div>
                  <b>{p.allocation}</b>
                </div>
              ))}
              <p>Unallocated: {result.unallocated}</p>
              <small>Estimates use the deterministic matching engine.</small>
            </div>
          )}
          <footer>
            Experimental · Unaudited · Attestations reduce Sybil risk only to
            the extent of issuer policy.
          </footer>
        </section>
      </main>
    </div>
  );
}

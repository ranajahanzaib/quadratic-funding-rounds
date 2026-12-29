"use client";
import { calculate } from "@qf/matching-engine";
import { useQueries } from "@tanstack/react-query";
import Image from "next/image";
import { useMemo, useState } from "react";
import type { Address, Hex } from "viem";
import { z } from "zod";
import catalog from "../public/demo/projects/index.json";

const metadataSchema = z.object({
  name: z.string().min(1).max(160),
  description: z.string().max(5000).default(""),
  image: z.string().optional(),
  links: z
    .array(
      z
        .string()
        .url()
        .refine((s) => s.startsWith("https://")),
    )
    .default([]),
});
export function projectName(uri: string) {
  return catalog.find((p) => p.uri === uri || p.name === uri)?.name ?? uri;
}
function safeImage(uri?: string) {
  return uri && (uri.startsWith("/demo/images/") || uri.startsWith("https://"))
    ? uri
    : undefined;
}
type ExplorerRound = {
  address: Address;
  id: string;
  state: number;
  matchingPool: string;
  projects: {
    id: Hex;
    recipient: Address;
    approved: boolean;
    direct: string;
    uri: string;
  }[];
  activity: {
    contributor: Address;
    project: Hex;
    amount: string;
    transaction: Hex;
    logIndex: number;
  }[];
};
export function ProjectExplorer({
  rounds,
  onSelect,
  selectedRound,
  selectedProject,
}: {
  rounds: ExplorerRound[];
  onSelect: (round: Address, project: Hex) => void;
  selectedRound?: Address;
  selectedProject: string;
}) {
  const [search, setSearch] = useState("");
  const [layout, setLayout] = useState<"grid" | "list">("grid");
  const entries = useMemo(
    () =>
      rounds.flatMap((r) =>
        r.projects
          .filter((p) => p.approved)
          .map((p) => ({ round: r, project: p })),
      ),
    [rounds],
  );
  const metadata = useQueries({
    queries: entries.map(({ project: p }) => ({
      queryKey: ["project-metadata", p.uri],
      staleTime: 300000,
      queryFn: async () => {
        const local = catalog.find((x) => x.uri === p.uri || x.name === p.uri);
        if (local) return metadataSchema.parse(local);
        if (!p.uri.startsWith("https://")) return null;
        const res = await fetch(p.uri, { signal: AbortSignal.timeout(8000) });
        if (!res.ok) throw new Error("Project metadata unavailable");
        return metadataSchema.parse(await res.json());
      },
      retry: false,
    })),
  });
  const estimates = useMemo(
    () =>
      new Map(
        rounds.map((r) => [
          r.address,
          calculate(
            r.activity.map((a) => ({
              project: a.project,
              contributor: a.contributor,
              amount: a.amount,
            })),
            BigInt(r.matchingPool),
          ),
        ]),
      ),
    [rounds],
  );
  const shown = entries
    .map((entry, i) => ({ ...entry, meta: metadata[i]?.data }))
    .filter((x) =>
      (x.meta?.name ?? projectName(x.project.uri))
        .toLowerCase()
        .includes(search.toLowerCase()),
    );
  const selected = entries.find(
    (x) =>
      x.round.address === selectedRound && x.project.id === selectedProject,
  );
  const selectedMeta = selected
    ? metadata[entries.indexOf(selected)]?.data
    : undefined;
  const selectedActivity =
    selected?.round.activity.filter(
      (a) => a.project.toLowerCase() === selected.project.id.toLowerCase(),
    ) ?? [];
  const selectedEstimate = selected
    ? estimates
        .get(selected.round.address)
        ?.projects.find((p) => p.project === selected.project.id.toLowerCase())
    : undefined;
  return (
    <section className="panel">
      <h2>Project directory</h2>
      <label>
        Search projects
        <input value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>
      <div className="headeractions">
        <button
          type="button"
          aria-pressed={layout === "grid"}
          onClick={() => setLayout("grid")}
        >
          Grid
        </button>
        <button
          type="button"
          aria-pressed={layout === "list"}
          onClick={() => setLayout("list")}
        >
          List
        </button>
      </div>
      {!shown.length && <p role="status">No matching projects.</p>}
      <div className={"project-directory " + layout}>
        {shown.map(({ round, project: p, meta }) => {
          const count = new Set(
            round.activity
              .filter((a) => a.project.toLowerCase() === p.id.toLowerCase())
              .map((a) => a.contributor.toLowerCase()),
          ).size;
          const image = safeImage(meta?.image);
          return (
            <button
              type="button"
              className="project-card"
              key={round.address + ":" + p.id}
              onClick={() => onSelect(round.address, p.id)}
            >
              {image && (
                <Image
                  src={image}
                  width={420}
                  height={290}
                  alt=""
                  unoptimized
                />
              )}
              <strong>{meta?.name ?? projectName(p.uri)}</strong>
              {meta?.description && <span>{meta.description}</span>}
              <small>
                Round {round.id} · {p.direct} base units · {count} contributors
              </small>
            </button>
          );
        })}
      </div>
      {selected && (
        <section className="panel">
          <div className="eyebrow">PROJECT / ROUND {selected.round.id}</div>
          <h2>{selectedMeta?.name ?? projectName(selected.project.uri)}</h2>
          <p>
            {selectedMeta?.description ?? "Project description unavailable."}
          </p>
          <p>Recipient {selected.project.recipient}</p>
          <p>Direct funding {selected.project.direct} base units</p>
          <p>
            Estimated matching {selectedEstimate?.allocation ?? "0"} base units
          </p>
          {selectedMeta?.links.map((link) => (
            <p key={link}>
              <a href={link} target="_blank" rel="noreferrer">
                {link}
              </a>
            </p>
          ))}
          <h3>Contribution history</h3>
          {!selectedActivity.length ? (
            <p>No contributions yet.</p>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>Contributor</th>
                  <th>Amount</th>
                </tr>
              </thead>
              <tbody>
                {selectedActivity.map((a) => (
                  <tr key={a.transaction + ":" + a.logIndex}>
                    <td>{a.contributor}</td>
                    <td>{a.amount}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="muted">
            Matching estimates use current contributions. Final allocations
            require a verified distribution manifest.
          </p>
        </section>
      )}
    </section>
  );
}

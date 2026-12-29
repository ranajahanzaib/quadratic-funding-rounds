import {
  createPublicClient,
  decodeEventLog,
  http,
  type Abi,
  type Address,
} from "viem";
import gateAbi from "../../../../../packages/contract-abis/generated/AttestationGate.json";
import round from "../../../../../packages/contract-abis/generated/QuadraticFundingRound.json";
import factory from "../../../../../packages/contract-abis/generated/RoundFactory.json";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    const target = process.env.QF_FACTORY as Address | undefined;
    if (!target || !process.env.QF_RPC_URL)
      return Response.json({ error: "Configure QF_FACTORY and QF_RPC_URL" });
    const c = createPublicClient({ transport: http(process.env.QF_RPC_URL) });
    const chain = await c.getChainId();
    if (![31337, 11155111, 84532].includes(chain))
      throw new Error("Unsupported network");
    const logs = await c.getLogs({
      address: target,
      fromBlock: BigInt(process.env.QF_FROM_BLOCK ?? "0"),
      toBlock: "latest",
    });
    const decoded = await import("viem").then(({ decodeEventLog }) =>
      logs.flatMap((l) => {
        try {
          const e = decodeEventLog({
            abi: factory as Abi,
            data: l.data,
            topics: l.topics,
          });
          return e.eventName === "RoundCreated"
            ? [e.args as unknown as { round: Address }]
            : [];
        } catch {
          return [];
        }
      }),
    );
    const rounds = await Promise.all(
      decoded.map(async ({ round: address }) => {
        const read = (functionName: string, args: unknown[] = []) =>
          c.readContract({ address, abi: round as Abi, functionName, args });
        const names = [
          "roundId",
          "organizer",
          "state",
          "token",
          "gate",
          "start",
          "end",
          "registrationEnd",
          "claimDeadline",
          "matchingPool",
          "directTotal",
          "root",
          "metadata",
          "verificationPeriod",
          "proposedAt",
          "matchingClaimed",
          "allocationTotal",
          "manifestHash",
          "minimum",
        ];
        const values = await Promise.all(names.map((n) => read(n)));
        const fields = Object.fromEntries(names.map((n, i) => [n, values[i]]));
        const events = await c.getLogs({
          address,
          fromBlock: BigInt(process.env.QF_FROM_BLOCK ?? "0"),
          toBlock: "latest",
        });
        const projects = events.flatMap((l) => {
          try {
            if (!l.topics.length) return [];
            const e = decodeProject({
              ...l,
              topics: l.topics as [`0x${string}`, ...`0x${string}`[]],
            });
            return e ? [e] : [];
          } catch {
            return [];
          }
        });
        const enriched = await Promise.all(
          projects.map(async (p) => ({
            ...p,
            approved: await read("approved", [p.id]),
            direct: await read("projectDirect", [p.id]),
            withdrawn: await read("directWithdrawn", [p.id]),
          })),
        );
        const activity = events.flatMap((l) => {
          try {
            const event = decodeEventLog({
              abi: round as Abi,
              data: l.data,
              topics: l.topics,
            });
            if (event.eventName !== "Contribution") return [];
            const a = event.args as unknown as {
              contributor: Address;
              project: string;
              amount: bigint;
            };
            return [
              {
                ...a,
                block: l.blockNumber,
                transaction: l.transactionHash,
                logIndex: l.logIndex,
              },
            ];
          } catch {
            return [];
          }
        });
        const history = events.flatMap((l) => {
          try {
            const event = decodeEventLog({
              abi: round as Abi,
              data: l.data,
              topics: l.topics,
            });
            if (
              !event.eventName ||
              ![
                "MatchingClaimed",
                "DirectPaid",
                "Refunded",
                "SponsorRefunded",
                "RootProposed",
                "StateChanged",
                "PoolDeposited",
              ].includes(event.eventName)
            )
              return [];
            return [
              {
                kind: event.eventName,
                args: event.args,
                block: l.blockNumber,
                transaction: l.transactionHash,
                logIndex: l.logIndex,
              },
            ];
          } catch {
            return [];
          }
        });
        const gateAddress = fields.gate as Address;
        const policy = await Promise.all(
          ["schema", "eas", "issuers"].map((functionName) =>
            c.readContract({
              address: gateAddress,
              abi: gateAbi as Abi,
              functionName,
            }),
          ),
        );
        return {
          address,
          id: fields.roundId,
          ...fields,
          policy: { schema: policy[0], eas: policy[1], issuers: policy[2] },
          projects: enriched,
          activity,
          history,
        };
      }),
    );
    return new Response(
      JSON.stringify({ target, chain, rounds }, (_, v) =>
        typeof v === "bigint" ? v.toString() : v,
      ),
      {
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        },
      },
    );
  } catch (e) {
    return Response.json({ error: String(e) }, { status: 500 });
  }
}
function decodeProject(l: {
  data: `0x${string}`;
  topics: [`0x${string}`, ...`0x${string}`[]];
}) {
  const e = decodeEventLog({
    abi: round as Abi,
    data: l.data,
    topics: l.topics,
  });
  if (e.eventName !== "ProjectRegistered") return null;
  const a = e.args as unknown as {
    project: string;
    recipient: string;
    uri: string;
  };
  return { id: a.project, recipient: a.recipient, uri: a.uri };
}

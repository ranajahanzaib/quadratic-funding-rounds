import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import {
  createPublicClient,
  http,
  keccak256,
  parseAbi,
  stringToHex,
  type Address,
} from "viem";

test.skip(!process.env.QF_E2E_PORT, "Requires the isolated Anvil workflow");
test("wallet eligibility, contribution, verification and claims", async ({
  page,
}) => {
  const rpc = process.env.QF_RPC_URL;
  if (!rpc) throw new Error("QF_RPC_URL is required");
  const deployment = JSON.parse(
    await readFile(process.env.QF_DEPLOYMENTS_DIR + "/local.json", "utf8"),
  );
  const client = createPublicClient({ transport: http(rpc) });
  const accounts = await client.request({ method: "eth_accounts" });
  const account = accounts[1] as Address;
  await page.exposeFunction(
    "localRpc",
    async (method: string, params: unknown[]) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts")
        return [account];
      const response = await fetch(rpc, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      });
      const data = await response.json();
      if (data.error) throw new Error(data.error.message);
      return data.result;
    },
  );
  await page.addInitScript(() => {
    const bridge = (
      window as unknown as {
        localRpc: (method: string, params: unknown[]) => Promise<unknown>;
      }
    ).localRpc;
    Object.assign(window, {
      ethereum: {
        isMetaMask: true,
        request: ({
          method,
          params = [],
        }: {
          method: string;
          params?: unknown[];
        }) => bridge(method, params),
        on: () => {},
        removeListener: () => {},
      },
    });
  });
  await page.goto("/");
  await expect(page.getByText("Connected · Chain 31337")).toBeVisible();
  await page.getByRole("button", { name: "Connect wallet" }).click();
  await expect(
    page.getByRole("button", { name: new RegExp(account.slice(0, 8), "i") }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Projects", exact: true }).click();
  await page.getByLabel("Search projects").fill("Urban Tree Inventory");
  await page.getByRole("button", { name: /Urban Tree Inventory/ }).click();
  await expect(
    page.getByRole("heading", { name: "Urban Tree Inventory" }),
  ).toBeVisible();
  await page.getByLabel("Amount (base units)").fill("5");
  await page.getByLabel("Credential UID").fill("0x" + "00".repeat(32));
  await page
    .getByRole("button", { name: "Check eligibility and balance" })
    .click();
  await expect(
    page.getByRole("status", { name: "Workspace activity" }),
  ).toContainText("Ineligible");
  await page
    .getByLabel("Credential UID")
    .fill(deployment.credentials[account.toLowerCase()]);
  await page
    .getByRole("button", { name: "Check eligibility and balance" })
    .click();
  await expect(
    page.getByRole("status", { name: "Workspace activity" }),
  ).toContainText("Eligible");
  const abi = parseAbi([
    "function contributions(address,bytes32) view returns (uint256)",
  ]);
  const project = keccak256(stringToHex("Urban Tree Inventory"));
  const read = () =>
    client.readContract({
      address: deployment.rounds[2],
      abi,
      functionName: "contributions",
      args: [account, project],
    });
  const before = await read();
  await page.getByRole("button", { name: "Approve token" }).click();
  await expect(
    page.getByRole("status", { name: "Workspace activity" }),
  ).toContainText("Confirmed:", {
    timeout: 30000,
  });
  await page.getByRole("button", { name: "Simulate and contribute" }).click();
  await expect.poll(read, { timeout: 30000 }).toBe(before + 5n);
  await page.getByRole("button", { name: "Distribution Verifier" }).click();
  await page.getByLabel("Round to verify").selectOption(deployment.rounds[1]);
  await page.getByRole("button", { name: "Reconstruct and verify" }).click();
  await expect(
    page.getByText("Chain verification failed or unavailable."),
  ).toBeVisible({ timeout: 30000 });
  await page.getByLabel("Round to verify").selectOption(deployment.rounds[0]);
  await page.getByRole("button", { name: "Reconstruct and verify" }).click();
  await expect(
    page.getByText("Chain snapshot and allocation verified."),
  ).toBeVisible({ timeout: 30000 });
  await page.getByRole("button", { name: "Claims", exact: true }).click();
  await page
    .getByRole("combobox", { name: "Round", exact: true })
    .selectOption(deployment.rounds[0]);
  await expect(
    page.getByRole("heading", { name: "Distribution accounting" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Claim history" }),
  ).toBeVisible();
});

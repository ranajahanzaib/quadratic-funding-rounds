import {
  decodeAbiParameters,
  parseAbi,
  type Address,
  type Hex,
  type PublicClient,
} from "viem";
export const easAbi = parseAbi([
  "struct Attestation { bytes32 uid; bytes32 schema; uint64 time; uint64 expirationTime; uint64 revocationTime; bytes32 refUID; address recipient; address attester; bool revocable; bytes data; }",
  "function getAttestation(bytes32 uid) view returns (Attestation)",
]);
export async function inspect(client: PublicClient, eas: Address, uid: Hex) {
  const a = await client.readContract({
    address: eas,
    abi: easAbi,
    functionName: "getAttestation",
    args: [uid],
  });
  let credential: boolean | null = null;
  try {
    if (a.data.length === 66)
      credential = decodeAbiParameters([{ type: "bool" }], a.data)[0];
  } catch {}
  const block = await client.getBlock();
  return {
    ...a,
    credential,
    expired: a.expirationTime !== 0n && a.expirationTime <= block.timestamp,
    revoked: a.revocationTime !== 0n,
  };
}

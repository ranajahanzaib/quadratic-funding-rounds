import { distribute, type Leaf } from "@qf/merkle-distribution";
import { writeFileSync } from "node:fs";
const a = "0x" + "11".repeat(20),
  b = "0x" + "22".repeat(20);
const leaves: Leaf[] = [
  ["31337", a, "7", "0x" + "01".repeat(32), b, "0", "123"],
  ["31337", a, "7", "0x" + "02".repeat(32), a, "1", "456"],
];
const tree = distribute(leaves);
writeFileSync(
  "contracts/test/merkle-fixture.json",
  JSON.stringify(
    { root: tree.root, leafHashInput: "", leaves: tree.entries },
    null,
    2,
  ),
);

// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
import {Test} from "forge-std/Test.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

contract MerkleTest is Test {
    function testGeneratedProof() public view {
        string memory json = vm.readFile("test/merkle-fixture.json");
        bytes32 root = vm.parseJsonBytes32(json, ".root");
        bytes32[] memory proof = vm.parseJsonBytes32Array(json, ".leaves[0].proof");
        bytes32 leaf = keccak256(
            bytes.concat(
                keccak256(
                    abi.encode(
                        uint256(31337),
                        address(0x1111111111111111111111111111111111111111),
                        uint256(7),
                        bytes32(uint256(0x0101010101010101010101010101010101010101010101010101010101010101)),
                        address(0x2222222222222222222222222222222222222222),
                        uint256(0),
                        uint256(123)
                    )
                )
            )
        );
        assertTrue(MerkleProof.verify(proof, root, leaf));
    }
}

// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {Script} from "forge-std/Script.sol";
import {RoundFactory} from "../src/RoundFactory.sol";
import {AttestationGate, IEAS} from "../src/QuadraticFundingRound.sol";
import {TestToken} from "../src/TestToken.sol";

contract Deploy is Script {
    function run() external returns (RoundFactory factory, AttestationGate gate, TestToken token) {
        uint256 id = block.chainid;
        require(id == 31337 || id == 11155111 || id == 84532, "test networks only");
        IEAS eas = IEAS(vm.envAddress("QF_EAS"));
        bytes32 schema = vm.envBytes32("QF_SCHEMA");
        address[] memory issuers = new address[](1);
        issuers[0] = vm.envAddress("QF_ISSUER");
        vm.startBroadcast();
        factory = new RoundFactory();
        gate = new AttestationGate(eas, schema, issuers);
        token = new TestToken();
        vm.stopBroadcast();
    }
}

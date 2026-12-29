// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
import {RoundTest} from "./Round.t.sol";
import {QuadraticFundingRound} from "../src/QuadraticFundingRound.sol";
import {TestToken} from "../src/TestToken.sol";

contract ContributorHandler {
    QuadraticFundingRound public immutable round;
    TestToken public immutable token;
    bytes32 constant PROJECT = bytes32(uint256(1));
    bytes32 constant UID = bytes32(uint256(5));

    constructor(QuadraticFundingRound r, TestToken t) {
        round = r;
        token = t;
        t.approve(address(r), type(uint256).max);
    }

    function contribute(uint96 seed) external {
        uint256 balance = token.balanceOf(address(this));
        if (balance == 0) return;
        round.contribute(PROJECT, 1 + uint256(seed) % balance, UID);
    }
}

contract AccountingInvariant is RoundTest {
    ContributorHandler handler;

    function setUp() public override {
        super.setUp();
        handler = new ContributorHandler(round, token);
        token.transfer(address(handler), 10000);
        eas.issue(bytes32(uint256(5)), SCHEMA, address(handler), address(this), 0, 0);
        targetContract(address(handler));
    }

    function invariantAccounting() public view {
        assertLe(round.matchingClaimed(), round.matchingPool());
        assertEq(token.balanceOf(address(round)), round.matchingPool() + round.directTotal());
        assertEq(round.directTotal(), round.projectDirect(PROJECT));
    }
}

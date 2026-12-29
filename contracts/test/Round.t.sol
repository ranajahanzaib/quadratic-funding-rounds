// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
import {Test} from "forge-std/Test.sol";
import {QuadraticFundingRound, AttestationGate, IEAS} from "../src/QuadraticFundingRound.sol";
import {TestToken} from "../src/TestToken.sol";

contract MockEAS {
    mapping(bytes32 => IEAS.Attestation) private records;

    function issue(bytes32 uid, bytes32 schema, address recipient, address issuer, uint64 expiry, uint64 revoked)
        external
    {
        records[uid] = IEAS.Attestation(
            uid, schema, uint64(block.timestamp), expiry, revoked, 0, recipient, issuer, true, abi.encode(true)
        );
    }

    function getAttestation(bytes32 uid) external view returns (IEAS.Attestation memory) {
        return records[uid];
    }
}

contract RoundTest is Test {
    TestToken token;
    MockEAS eas;
    AttestationGate gate;
    QuadraticFundingRound round;
    address alice = address(0xa11ce);
    bytes32 constant PROJECT = bytes32(uint256(1));
    bytes32 constant UID = bytes32(uint256(2));
    bytes32 constant SCHEMA = bytes32(uint256(3));

    function setUp() public virtual {
        token = new TestToken();
        eas = new MockEAS();
        address[] memory issuers = new address[](1);
        issuers[0] = address(this);
        gate = new AttestationGate(IEAS(address(eas)), SCHEMA, issuers);
        uint64 t = uint64(block.timestamp);
        round = new QuadraticFundingRound(
            address(this), token, gate, 0, "ipfs:test", t + 10, t + 20, t + 40, 10, t + 100, 1
        );
        token.approve(address(round), 1000);
        round.deposit(1000);
        round.openRegistration();
        vm.prank(alice);
        round.register(PROJECT, alice, "ipfs:project");
        round.approve(PROJECT);
        token.transfer(alice, 100);
        vm.prank(alice);
        token.approve(address(round), 100);
        eas.issue(UID, SCHEMA, alice, address(this), 0, 0);
        vm.warp(t + 20);
        round.open();
    }

    function testLifecycle() public {
        vm.prank(alice);
        round.contribute(PROJECT, 100, UID);
        uint256 end = round.end();
        vm.warp(end);
        round.close();
        bytes32 leaf = keccak256(
            bytes.concat(
                keccak256(
                    abi.encode(block.chainid, address(round), uint256(0), PROJECT, alice, uint256(0), uint256(500))
                )
            )
        );
        round.propose(leaf, bytes32(uint256(4)), 500);
        vm.expectRevert();
        round.finalize();
        vm.warp(end + 10);
        round.finalize();
        bytes32[] memory proof = new bytes32[](0);
        round.claim(0, PROJECT, alice, 500, proof);
        vm.expectRevert();
        round.claim(0, PROJECT, alice, 500, proof);
        round.withdrawDirect(PROJECT);
        assertEq(token.balanceOf(alice), 600);
        assertLe(round.matchingClaimed(), round.matchingPool());
    }

    function testRevocationAndUnauthorized() public {
        eas.issue(UID, SCHEMA, alice, address(this), 0, 1);
        vm.startPrank(alice);
        vm.expectRevert();
        round.contribute(PROJECT, 1, UID);
        vm.expectRevert();
        round.propose(bytes32(uint256(1)), bytes32(uint256(1)), 1);
        vm.stopPrank();
    }

    function testFuzzContribution(uint96 amount) public {
        amount = uint96(bound(amount, 1, 100));
        vm.prank(alice);
        round.contribute(PROJECT, amount, UID);
        assertEq(round.directTotal(), amount);
    }

    function testExpiredAndWrongSchema() public {
        eas.issue(UID, SCHEMA, alice, address(this), uint64(block.timestamp), 0);
        vm.prank(alice);
        vm.expectRevert();
        round.contribute(PROJECT, 1, UID);
        eas.issue(UID, bytes32(uint256(99)), alice, address(this), 0, 0);
        vm.prank(alice);
        vm.expectRevert();
        round.contribute(PROJECT, 1, UID);
    }

    function testReplacementRestartsDelayAndInvalidProof() public {
        vm.warp(round.end());
        round.close();
        round.propose(bytes32(uint256(1)), bytes32(uint256(2)), 1);
        vm.warp(block.timestamp + 9);
        round.propose(bytes32(uint256(3)), bytes32(uint256(4)), 1);
        vm.warp(block.timestamp + 1);
        vm.expectRevert();
        round.finalize();
        vm.warp(round.proposedAt() + 10);
        round.finalize();
        bytes32[] memory proof = new bytes32[](0);
        vm.expectRevert();
        round.claim(0, PROJECT, alice, 1, proof);
    }

    function testUnauthorizedCancellationAndDeadline() public {
        vm.prank(alice);
        vm.expectRevert();
        round.cancel();
        vm.warp(round.end());
        vm.prank(alice);
        vm.expectRevert();
        round.contribute(PROJECT, 1, UID);
    }

    function testCancelledSponsorRefund() public {
        uint64 t = uint64(block.timestamp);
        QuadraticFundingRound fresh = new QuadraticFundingRound(
            address(this), token, gate, 1, "ipfs:test", t + 10, t + 20, t + 40, 10, t + 100, 1
        );
        token.approve(address(fresh), 100);
        fresh.deposit(100);
        fresh.cancel();
        uint256 beforeBalance = token.balanceOf(address(this));
        fresh.refundSponsor();
        assertEq(token.balanceOf(address(this)), beforeBalance + 100);
        assertEq(fresh.matchingPool(), 0);
        vm.expectRevert();
        fresh.refundSponsor();
    }

    function testUnusedSponsorRefund() public {
        vm.warp(round.end());
        round.close();
        vm.warp(round.claimDeadline() + 1);
        uint256 beforeBalance = token.balanceOf(address(this));
        round.refundUnused();
        assertEq(token.balanceOf(address(this)), beforeBalance + 1000);
        vm.expectRevert();
        round.refundUnused();
    }
}

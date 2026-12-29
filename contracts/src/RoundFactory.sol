// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;
import {QuadraticFundingRound, AttestationGate, IEAS, IERC20} from "./QuadraticFundingRound.sol";

contract RoundFactory {
    uint256 public constant VERSION = 1;
    address[] public rounds;
    event RoundCreated(uint256 indexed id, address indexed round, address indexed organizer);
    event GateCreated(address indexed gate, address indexed issuer);

    function createGate(IEAS eas, bytes32 schema, address[] calldata issuers) external returns (address) {
        AttestationGate gate = new AttestationGate(eas, schema, issuers);
        emit GateCreated(address(gate), msg.sender);
        return address(gate);
    }

    function create(
        IERC20 token,
        AttestationGate gate,
        string calldata metadata,
        uint64 registrationEnd,
        uint64 start,
        uint64 end,
        uint64 delay,
        uint64 deadline,
        uint256 minimum
    ) external returns (address) {
        uint256 id = rounds.length;
        QuadraticFundingRound round = new QuadraticFundingRound(
            msg.sender, token, gate, id, metadata, registrationEnd, start, end, delay, deadline, minimum
        );
        rounds.push(address(round));
        emit RoundCreated(id, address(round), msg.sender);
        return address(round);
    }
}

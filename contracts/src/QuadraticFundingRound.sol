// SPDX-License-Identifier: MIT
pragma solidity 0.8.39;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {MerkleProof} from "@openzeppelin/contracts/utils/cryptography/MerkleProof.sol";

interface IEAS {
    struct Attestation {
        bytes32 uid;
        bytes32 schema;
        uint64 time;
        uint64 expirationTime;
        uint64 revocationTime;
        bytes32 refUID;
        address recipient;
        address attester;
        bool revocable;
        bytes data;
    }
    function getAttestation(bytes32 uid) external view returns (Attestation memory);
}

contract AttestationGate {
    IEAS public immutable eas;
    bytes32 public immutable schema;
    mapping(address => bool) public trusted;
    address[] private issuerList;

    function issuers() external view returns (address[] memory) {
        return issuerList;
    }

    constructor(IEAS service, bytes32 schema_, address[] memory issuers_) {
        require(address(service).code.length > 0 && schema_ != 0 && issuers_.length > 0);
        eas = service;
        schema = schema_;
        for (uint256 i; i < issuers_.length; ++i) {
            require(issuers_[i] != address(0));
            require(!trusted[issuers_[i]]);
            trusted[issuers_[i]] = true;
            issuerList.push(issuers_[i]);
        }
    }

    function eligible(bytes32 uid, address recipient) external view returns (bool) {
        IEAS.Attestation memory a = eas.getAttestation(uid);
        return uid != 0 && a.uid == uid && a.schema == schema && a.recipient == recipient && trusted[a.attester]
            && a.revocationTime == 0 && (a.expirationTime == 0 || a.expirationTime > block.timestamp)
            && a.data.length == 32 && keccak256(a.data) == keccak256(abi.encode(true));
    }
}

contract QuadraticFundingRound is ReentrancyGuard {
    using SafeERC20 for IERC20;
    enum State {
        Draft,
        Registration,
        Contribution,
        Closed,
        Proposed,
        Finalized,
        Completed,
        Cancelled
    }
    State public state;
    address public immutable organizer;
    IERC20 public immutable token;
    AttestationGate public immutable gate;
    uint256 public immutable roundId;
    uint64 public immutable registrationEnd;
    uint64 public immutable start;
    uint64 public immutable end;
    uint64 public immutable verificationPeriod;
    uint64 public immutable claimDeadline;
    uint256 public immutable minimum;
    bytes32 public immutable configHash;
    string public metadata;
    uint256 public matchingPool;
    uint256 public matchingClaimed;
    uint256 public directTotal;
    bytes32 public root;
    bytes32 public manifestHash;
    uint256 public allocationTotal;
    uint256 public proposedAt;
    mapping(bytes32 => address) public projects;
    mapping(bytes32 => bool) public approved;
    mapping(address => mapping(bytes32 => uint256)) public contributions;
    mapping(bytes32 => uint256) public projectDirect;
    mapping(bytes32 => uint256) public directWithdrawn;
    mapping(uint256 => bool) public redeemed;

    event ProjectRegistered(bytes32 indexed project, address recipient, string uri);
    event ProjectApproved(bytes32 indexed project);
    event PoolDeposited(address indexed sponsor, uint256 amount);
    event Contribution(
        address indexed contributor, bytes32 indexed project, uint256 amount, bytes32 credential, address gate
    );
    event StateChanged(State state);
    event RootProposed(bytes32 root, bytes32 manifestHash, uint256 total);
    event MatchingClaimed(uint256 indexed index, bytes32 indexed project, address recipient, uint256 amount);
    event DirectPaid(bytes32 indexed project, address recipient, uint256 amount);
    event Refunded(address indexed contributor, bytes32 indexed project, uint256 amount);
    event SponsorRefunded(address indexed sponsor, uint256 amount);
    modifier onlyOrganizer() {
        require(msg.sender == organizer, "organizer");
        _;
    }

    constructor(
        address owner,
        IERC20 asset,
        AttestationGate policy,
        uint256 id,
        string memory uri,
        uint64 registrationEnd_,
        uint64 start_,
        uint64 end_,
        uint64 delay_,
        uint64 deadline_,
        uint256 min_
    ) {
        require(owner != address(0) && address(asset).code.length > 0 && address(policy).code.length > 0);
        require(
            block.timestamp < registrationEnd_ && registrationEnd_ <= start_ && start_ < end_ && delay_ > 0
                && uint256(end_) + delay_ < deadline_ && min_ > 0
        );
        organizer = owner;
        token = asset;
        gate = policy;
        roundId = id;
        metadata = uri;
        registrationEnd = registrationEnd_;
        start = start_;
        end = end_;
        verificationPeriod = delay_;
        claimDeadline = deadline_;
        minimum = min_;
        configHash = keccak256(
            abi.encode(owner, asset, policy, id, uri, registrationEnd_, start_, end_, delay_, deadline_, min_)
        );
    }

    function openRegistration() external onlyOrganizer {
        require(state == State.Draft && block.timestamp < registrationEnd);
        state = State.Registration;
        emit StateChanged(state);
    }

    function register(bytes32 project, address recipient, string calldata uri) external {
        require(
            state == State.Registration && block.timestamp < registrationEnd && project != 0
                && projects[project] == address(0) && recipient == msg.sender
        );
        projects[project] = recipient;
        emit ProjectRegistered(project, recipient, uri);
    }

    function approve(bytes32 project) external onlyOrganizer {
        require(state == State.Registration && block.timestamp < registrationEnd && projects[project] != address(0));
        approved[project] = true;
        emit ProjectApproved(project);
    }

    function deposit(uint256 amount) external nonReentrant {
        require((state == State.Draft || state == State.Registration) && block.timestamp < start && amount > 0);
        _receive(amount);
        sponsorDeposits[msg.sender] += amount;
        matchingPool += amount;
        emit PoolDeposited(msg.sender, amount);
    }

    function _receive(uint256 amount) private {
        uint256 before_ = token.balanceOf(address(this));
        token.safeTransferFrom(msg.sender, address(this), amount);
        require(token.balanceOf(address(this)) == before_ + amount, "unsupported token");
    }

    function open() external {
        require(state == State.Registration && block.timestamp >= start && block.timestamp < end);
        state = State.Contribution;
        emit StateChanged(state);
    }

    function contribute(bytes32 project, uint256 amount, bytes32 credential) external nonReentrant {
        require(
            state == State.Contribution && block.timestamp >= start && block.timestamp < end && approved[project]
                && amount >= minimum && gate.eligible(credential, msg.sender)
        );
        contributions[msg.sender][project] += amount;
        projectDirect[project] += amount;
        directTotal += amount;
        _receive(amount);
        emit Contribution(msg.sender, project, amount, credential, address(gate));
    }

    function close() external {
        require((state == State.Contribution || state == State.Registration) && block.timestamp >= end);
        state = State.Closed;
        emit StateChanged(state);
    }

    function cancel() external onlyOrganizer {
        require(state == State.Draft || state == State.Registration);
        state = State.Cancelled;
        emit StateChanged(state);
    }

    function refund(bytes32 project) external nonReentrant {
        require(state == State.Cancelled);
        uint256 amount = contributions[msg.sender][project];
        require(amount > 0);
        contributions[msg.sender][project] = 0;
        projectDirect[project] -= amount;
        directTotal -= amount;
        token.safeTransfer(msg.sender, amount);
        emit Refunded(msg.sender, project, amount);
    }
    // Cancellation is restricted to pre-contribution states; sponsor deposits are returned pro rata by deposit.
    mapping(address => uint256) public sponsorDeposits;

    function refundSponsor() external nonReentrant {
        require(state == State.Cancelled);
        uint256 amount = sponsorDeposits[msg.sender];
        require(amount > 0);
        sponsorDeposits[msg.sender] = 0;
        matchingPool -= amount;
        token.safeTransfer(msg.sender, amount);
        emit SponsorRefunded(msg.sender, amount);
    }

    function propose(bytes32 root_, bytes32 manifest_, uint256 total) external onlyOrganizer {
        require(
            (state == State.Closed || state == State.Proposed) && root_ != 0 && manifest_ != 0 && total <= matchingPool
                && block.timestamp + verificationPeriod < claimDeadline
        );
        root = root_;
        manifestHash = manifest_;
        allocationTotal = total;
        proposedAt = block.timestamp;
        state = State.Proposed;
        emit RootProposed(root_, manifest_, total);
        emit StateChanged(state);
    }

    function finalize() external {
        require(
            state == State.Proposed && block.timestamp >= proposedAt + verificationPeriod
                && block.timestamp < claimDeadline
        );
        state = State.Finalized;
        emit StateChanged(state);
    }

    function claim(uint256 index, bytes32 project, address recipient, uint256 amount, bytes32[] calldata proof)
        external
        nonReentrant
    {
        require(
            state == State.Finalized && block.timestamp <= claimDeadline && !redeemed[index] && recipient != address(0)
                && projects[project] == recipient && approved[project] && amount > 0
        );
        bytes32 leaf = keccak256(
            bytes.concat(
                keccak256(abi.encode(block.chainid, address(this), roundId, project, recipient, index, amount))
            )
        );
        require(MerkleProof.verifyCalldata(proof, root, leaf) && matchingClaimed + amount <= allocationTotal);
        redeemed[index] = true;
        matchingClaimed += amount;
        token.safeTransfer(recipient, amount);
        emit MatchingClaimed(index, project, recipient, amount);
    }

    function withdrawDirect(bytes32 project) external nonReentrant {
        require(
            state == State.Closed || state == State.Proposed || state == State.Finalized || state == State.Completed
        );
        uint256 amount = projectDirect[project] - directWithdrawn[project];
        require(amount > 0);
        directWithdrawn[project] += amount;
        token.safeTransfer(projects[project], amount);
        emit DirectPaid(project, projects[project], amount);
    }

    function complete() external {
        require(state == State.Finalized && block.timestamp > claimDeadline);
        state = State.Completed;
        emit StateChanged(state);
    }

    function refundUnused() external nonReentrant {
        require(
            state == State.Completed
                || ((state == State.Closed || state == State.Proposed) && block.timestamp > claimDeadline)
        );
        uint256 deposited = sponsorDeposits[msg.sender];
        require(deposited > 0);
        sponsorDeposits[msg.sender] = 0;
        uint256 amount = Math.mulDiv(deposited, matchingPool - matchingClaimed, matchingPool);
        token.safeTransfer(msg.sender, amount);
        emit SponsorRefunded(msg.sender, amount);
    }
}

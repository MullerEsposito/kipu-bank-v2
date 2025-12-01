// SPDX-License-Identifier: MIT
pragma solidity ^0.8.0;

import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

contract MockV3Aggregator is AggregatorV3Interface {
  uint8 public decimals;
  int256 public latestAnswer;
  uint256 public latestTimestamp;
  uint256 public latestRound;

  mapping(uint80 => int256) public getAnswer;
  mapping(uint80 => uint256) public getTimestamp;
  mapping(uint256 => int256) public getAnswer2;
  mapping(uint256 => uint256) public getTimestamp2;

  constructor(uint8 _decimals, int256 _initialAnswer) {
    decimals = _decimals;
    updateAnswer(_initialAnswer);
  }

  function updateAnswer(int256 _answer) public {
    latestAnswer = _answer;
    latestTimestamp = block.timestamp;
    latestRound++;
    getAnswer[uint80(latestRound)] = _answer;
    getTimestamp[uint80(latestRound)] = block.timestamp;
  }

  function updateRoundData(uint80 _roundId, int256 _answer, uint256 _timestamp) public {
    latestRound = _roundId;
    latestAnswer = _answer;
    latestTimestamp = _timestamp;
    getAnswer[_roundId] = _answer;
    getTimestamp[_roundId] = _timestamp;
  }

  function getRoundData(uint80 _roundId) external view override returns (
    uint80 roundId,
    int256 answer,
    uint256 startedAt,
    uint256 updatedAt,
    uint80 answeredInRound
  ) {
    return (
      _roundId,
      getAnswer[_roundId],
      getTimestamp[_roundId],
      getTimestamp[_roundId],
      _roundId
    );
  }

  function latestRoundData() external view override returns (
    uint80 roundId,
    int256 answer,
    uint256 startedAt,
    uint256 updatedAt,
    uint80 answeredInRound
  ) {
    return (
      uint80(latestRound),
      latestAnswer,
      latestTimestamp,
      latestTimestamp,
      uint80(latestRound)
    );
  }

  function description() external pure override returns (string memory) {
    return "v0.8/tests/MockV3Aggregator.sol";
  }

  function version() external pure override returns (uint256) {
    return 0;
  }
}

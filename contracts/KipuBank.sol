// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "./modifiers/KipuBankModifiers.sol";
import "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import "@chainlink/contracts/src/v0.8/shared/interfaces/AggregatorV3Interface.sol";

/**
 * @title KipuBank
 * @dev A simple contract that allows users to deposit and store native tokens (ETH) and ERC-20 tokens.
 */
contract KipuBank is KipuBankModifiers {
    using SafeERC20 for IERC20;

    /*//////////////////////////////////////////////////////////////
                        CONSTANTS & IMMUTABLES
  //////////////////////////////////////////////////////////////*/

    // Constants
    address private constant ETH_ADDRESS = address(0);
    uint8 private constant ACCOUNTING_DECIMALS = 6;

    // Immutables
    uint256 public immutable LIMIT_PER_WITHDRAW;
    uint256 public immutable BANK_CAP; // In USD (no decimals)

    // Internal
    AggregatorV3Interface internal priceFeed;

    /*//////////////////////////////////////////////////////////////
                        STATE VARIABLES
  //////////////////////////////////////////////////////////////*/

    mapping(address => AggregatorV3Interface) public token_priceFeeds;
    mapping(address => uint256) public depositCount;
    mapping(address => uint256) public withdrawCount;
    mapping(address => mapping(address => uint256)) private balances;

    uint256 public totalDepositsUSD;

    /*//////////////////////////////////////////////////////////////
                        EVENTS
  //////////////////////////////////////////////////////////////*/

  event Deposited(address indexed user, address indexed token, uint256 amount);
  event Withdrawn(address indexed user, address indexed token, uint256 amount);

    /*//////////////////////////////////////////////////////////////
                        ERRORS
  //////////////////////////////////////////////////////////////*/

    error TransferFailed();
    error TokenPriceFeedNotFound();

    /*//////////////////////////////////////////////////////////////
                        CONSTRUCTOR
  //////////////////////////////////////////////////////////////*/

    constructor(uint256 _LIMIT_PER_WITHDRAW, uint256 _BANK_CAP) {
        /**
         * Network: Ethereum Sepolia
         * Aggregator: ETH/USD
         * Other Data Feeds: https://docs.chain.link/data-feeds/price-feeds/addresses
         */
        address _priceFeedAddress = 0x694AA1769357215DE4FAC081bf1f309aDC325306;
        LIMIT_PER_WITHDRAW = _LIMIT_PER_WITHDRAW;
        BANK_CAP = _BANK_CAP;
    token_priceFeeds[ETH_ADDRESS] = AggregatorV3Interface(_priceFeedAddress);

        _grantRole(DEFAULT_ADMIN_ROLE, msg.sender);
    }

    /*//////////////////////////////////////////////////////////////
                      DEPOSIT FUNCTIONS
  //////////////////////////////////////////////////////////////*/

    /**
     * @dev Allows a user to deposit ETH into their personal vault.
     */
    receive() external payable {
        _deposit(ETH_ADDRESS, msg.value);
    }

    /**
     * @dev Allows a user to deposit ERC-20 tokens.
     */
  function depositToken(address token, uint256 amount) external nonZeroAmount(amount) {
        _deposit(token, amount);
    }

    /*//////////////////////////////////////////////////////////////
                        WITHDRAWAL FUNCTIONS
  //////////////////////////////////////////////////////////////*/

    /**
     * @dev Allows a user to withdraw ETH from their personal vault.
     */
  function withdraw(address token, uint256 amount) external
        onlyWithdrawer
        nonZeroAmount(amount)
        hasSufficientBalance(balances[msg.sender][token], amount)
        withinWithdrawLimit(amount, LIMIT_PER_WITHDRAW)
    {
        balances[msg.sender][token] -= amount;
        totalDepositsUSD -= convertToAccountingValue(token, amount);
        withdrawCount[msg.sender]++;

        if (token == ETH_ADDRESS) {
            (bool success, ) = payable(msg.sender).call{value: amount}("");
            if (!success) revert TransferFailed();
        } else {
            IERC20(token).safeTransfer(msg.sender, amount);
        }

        emit Withdrawn(msg.sender, token, amount);
    }

    /*//////////////////////////////////////////////////////////////
                        ADMIN FUNCTIONS
  //////////////////////////////////////////////////////////////*/

  function addTokenPriceFeed(address token, address _priceFeed) external onlyAdmin {
        token_priceFeeds[token] = AggregatorV3Interface(_priceFeed);
    }

    /**
     * @dev Returns the stored balance of a specific address.
     */
  function getBalanceOf(address user, address token) external view onlyAdmin returns (uint256) {
        return balances[user][token];
    }

  /*//////////////////////////////////////////////////////////////
                        VIEW FUNCTIONS
  //////////////////////////////////////////////////////////////*/

  /**
    * @dev Returns the stored balance of the caller.
    */
  function getBalance(address token) external view returns (uint256) {
    return balances[msg.sender][token];
  }

  /*//////////////////////////////////////////////////////////////
                        INTERNAL FUNCTIONS
  //////////////////////////////////////////////////////////////*/

  /**
     * @dev Allows a user to deposit any token into their personal vault.
     * Calculate max token allowed based on USD Cap
     * Cap (USD) * 1e18 / Price (USD/Token) = Max Token
     */
  function _deposit(address token, uint256 amount) internal nonZeroAmount(amount) {
        if (token == ETH_ADDRESS) {
            require(msg.value == amount, "ETH amount mismatch");
        } else {
            require(msg.value == 0, "ETH sent with deposit");
        }

        uint256 amountUSD = convertToAccountingValue(token, amount);

        if (totalDepositsUSD + amountUSD > BANK_CAP) {
            revert BankCapExceeded();
        }

        totalDepositsUSD += amountUSD;
        balances[msg.sender][token] += amount;
        depositCount[msg.sender]++;

        if (token != ETH_ADDRESS) {
            IERC20(token).safeTransferFrom(msg.sender, address(this), amount);
        }

        _grantRole(WITHDRAWER_ROLE, msg.sender);

        emit Deposited(msg.sender, token, amount);
    }

    /**
     * @dev Converte o valor de um token para o padrão de contabilidade (6 decimais USDC)
     * @param token Endereço do token
     * @param amount Quantidade do token em suas unidades nativas
     * @return Valor em USD com 6 decimais
     */
  function convertToAccountingValue(address token, uint256 amount) internal view returns (uint256) {
        uint256 tokenPriceUSD = getTokenPrice(token); // Preço com 18 decimais
        uint8 tokenDecimals = getTokenDecimals(token);

        // Calcular valor em USD com 18 decimais
        // (amount * price) / 10^tokenDecimals = USD com 18 decimais
        uint256 valueUSD18 = (amount * tokenPriceUSD) / (10 ** tokenDecimals);

        // Converter de 18 decimais para 6 decimais (USDC)
        return valueUSD18 / 1e12;
    }

    /**
     * @dev Retorna os decimais de um token (ETH = 18, ERC20 = token.decimals())
     */
    function getTokenDecimals(address token) internal view returns (uint8) {
        if (token == ETH_ADDRESS) {
            return 18;
        }
        return IERC20Metadata(token).decimals();
    }

    /**
     * @dev Returns the latest token/USD price with 18 decimals.
     */
    function getTokenPrice(address _token) internal view returns (uint256) {
    require(address(token_priceFeeds[_token]) != address(0), TokenPriceFeedNotFound());
        // (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)
        (, int price, , , ) = token_priceFeeds[_token].latestRoundData();

        // Chainlink returns price with 8 decimals, we scale to 18
        return uint256(price) * 1e10;
    }
}

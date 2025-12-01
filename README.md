# KipuBank V2

A smart contract for depositing and withdrawing ETH and ERC-20 tokens with unified USD accounting and configurable limits.

## 🚀 New in V2

This version introduces significant architectural improvements to support a multi-asset banking system:

### 1. Unified USD Accounting
Instead of tracking caps in ETH, the bank now tracks its total exposure in **USD** (normalized to 6 decimals, USDC standard).
- **Why?** To allow a single `BANK_CAP` to apply across all assets (ETH, USDC, WBTC, etc.) regardless of their individual prices or decimals.
- **How?** Every deposit and withdrawal is converted to its USD equivalent using Chainlink Price Feeds before updating the global `totalDepositsUSD`.

### 2. Multi-Token Support
The contract now supports depositing and withdrawing any ERC-20 token for which a Chainlink Price Feed is configured.
- **Why?** To expand the bank's utility beyond just ETH.
- **How?** A mapping `token_priceFeeds` links supported tokens to their respective aggregators.

### 3. Unified API
- `receive()` handles ETH deposits automatically.
- `depositToken()` handles ERC-20 deposits.
- `withdraw(token, amount)` handles both ETH and ERC-20 withdrawals via a single interface.

---

## 📋 Features

- **Multi-Asset Support**: Deposit ETH and any supported ERC-20 token.
- **Unified Cap**: Global `BANK_CAP` in USD enforces a limit on total value locked.
- **Price Feeds**: Real-time asset valuation using Chainlink Oracles.
- **Decimal Normalization**: Automatically handles tokens with different decimals (18 for ETH, 6 for USDC, 8 for WBTC, etc.).
- **Access Control**: Role-based permissions for withdrawals and admin functions.

## 🔧 Installation

```bash
# Install dependencies
npm install

# Compile contracts
npx hardhat compile

# Run tests
npx hardhat test
```

## 🚀 Deployment & Interaction

### 1. Deployment
The constructor requires two parameters:
- `_LIMIT_PER_WITHDRAW`: Max amount per withdrawal (in **USD with 6 decimals**).
- `_BANK_CAP`: Global cap in **USD with 6 decimals** (e.g., `100000000000` for $100,000.00).

```typescript
// Example deployment script snippet
const kipuBank = await KipuBank.deploy(
  100000n * 10n ** 6n,     // $100,000 Withdraw Limit (6 decimals)
  1000000n * 10n ** 6n     // $1,000,000 Bank Cap (6 decimals)
);
```

### 2. Configuring Tokens (Admin Only)
Before users can deposit a token, the admin must register its Chainlink Price Feed:

```solidity
// Register ETH Price Feed
kipuBank.addTokenPriceFeed(address(0), "0x..."); 

// Register USDC Price Feed
kipuBank.addTokenPriceFeed("0xA0b8...", "0x..."); 
```

### 3. User Interaction
- **Deposit ETH**: Send ETH directly to the contract address.
- **Deposit Token**: Approve the contract first, then call `depositToken(tokenAddress, amount)`.
- **Withdraw**: Call `withdraw(tokenAddress, amount)`.

## 🧠 Design Decisions & Trade-offs

### USD Normalization (6 Decimals)
We chose to normalize all internal accounting to **6 decimals** (USDC standard) rather than 18.
- **Trade-off**: Slight loss of precision for extremely small values (dust).
- **Benefit**: Compatibility with high-value tokens and consistency with the most common stablecoins. It avoids overflow issues when calculating USD values for tokens with high decimals + high price.

### On-Deposit Conversion
We calculate the USD value at the **moment of deposit/withdrawal** to update the global counter.
- **Trade-off**: The `totalDepositsUSD` variable represents the historical USD value at the time of action, not the *current* market value of assets held.
- **Reason**: Recalculating the total value of all held assets on every transaction would require iterating through all supported tokens, which is prohibitively expensive (gas limit issues). This approach is O(1) and gas-efficient.

### Unified Withdraw Function
We merged `withdraw` and `withdrawToken` into a single `withdraw(token, amount)` function.
- **Benefit**: Simplifies the frontend integration and contract interface.
- **Implementation**: The function checks if `token == address(0)` to decide whether to transfer ETH or ERC-20.

## 📝 Contract Details

### State Variables
 - `BANK_CAP`: Total limit in USD (6 decimals).
 - `totalDepositsUSD`: Current total deposits tracked in USD.
 - `token_priceFeeds`: Mapping of Token Address -> Chainlink Aggregator.

### Main Functions
 - `receive()`: Deposit ETH.
 - `depositToken(token, amount)`: Deposit ERC-20.
 - `withdraw(token, amount)`: Withdraw asset.
 - `addTokenPriceFeed(token, feed)`: Whitelist a token (Admin).
 - `getBalance(token)`: View user's balance of a specific asset.

## 📄 License

MIT
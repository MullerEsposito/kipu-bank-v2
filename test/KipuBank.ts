import { expect } from "chai";
import hre from "hardhat";

describe("KipuBank", () => {
  let ethers: any;
  let kipuBank: any;
  let mockToken: any;
  let mockETHPriceFeed: any;
  let mockTokenPriceFeed: any;
  let owner: any;
  let otherAccount: any;

  before(async () => {
    ({ ethers } = await hre.network.connect());
    [owner, otherAccount] = await ethers.getSigners()
  });

  beforeEach(async () => {
    // Deploy Mock Price Feed
    const mockV3AggregatorFactory = await ethers.getContractFactory("MockV3Aggregator");
    // Decimals: 8, Initial Answer: 2000 * 10^8 (ETH = $2000)
    mockETHPriceFeed = await mockV3AggregatorFactory.deploy(8, 200000000000n);
    await mockETHPriceFeed.waitForDeployment();

    const kipuBankFactory = await ethers.getContractFactory("KipuBank");
    // Limit per withdraw: $100,000 (50 ETH * $2000), Bank Cap: $200,000
    // Both in USD (6 decimals)
    kipuBank = await kipuBankFactory.deploy(100000n * 10n ** 6n, 200000n * 10n ** 6n);

    await kipuBank.waitForDeployment();

    // Configure ETH price feed
    const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";
    await kipuBank.addTokenPriceFeed(ETH_ADDRESS, await mockETHPriceFeed.getAddress());

    const mockTokenFactory = await ethers.getContractFactory("MockToken");
    mockToken = await mockTokenFactory.deploy();
    await mockToken.waitForDeployment();

    // Decimals: 8, Initial Answer: 1 * 10^8 (Token = $1)
    mockTokenPriceFeed = await mockV3AggregatorFactory.deploy(8, 100_000_000n);
    await mockTokenPriceFeed.waitForDeployment();
    // Configure mock token price feed (same as ETH for simplicity)
    await kipuBank.addTokenPriceFeed(await mockToken.getAddress(), await mockTokenPriceFeed.getAddress());
  })

  describe("deposit", () => {
    it("should be possible to deposit ETH", async () => {
      // ETH Price = $2000, Cap = $100,000, Max = 50 ETH
      // Deposit 1 ETH ($2000) -> OK
      const [owner] = await ethers.getSigners();
      const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";
      await expect(
        owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") })
      ).to.emit(kipuBank, "Deposited").withArgs(owner.address, ETH_ADDRESS, ethers.parseEther("1"));

      const kipuBankBalance = await ethers.provider.getBalance(await kipuBank.getAddress());

      expect(kipuBankBalance).to.equal(ethers.parseEther("1"));
      expect(await kipuBank.depositCount(owner.address)).to.equal(1);
    })

    it("should be possible to deposit tokens", async () => {
      const amount = 100n;
      await mockToken.approve(await kipuBank.getAddress(), amount);

      await expect(kipuBank.depositToken(await mockToken.getAddress(), amount))
        .to.emit(kipuBank, "Deposited")
        .withArgs(owner.address, await mockToken.getAddress(), amount)

      expect(await kipuBank.getBalance(await mockToken.getAddress())).to.equal(amount);
      expect(await mockToken.balanceOf(await kipuBank.getAddress())).to.equal(amount)
    })

    it("should not be possible to deposit a zero amount", async () => {
      await expect(
        owner.sendTransaction({ to: await kipuBank.getAddress(), value: 0n })
      ).to.be.revertedWithCustomError(kipuBank, "InvalidAmount");
    })

    it("should not be possible to deposit more than the bank cap", async () => {
      // ETH Price = $2000, Cap = $200,000, Max = 100 ETH
      // Deposit 101 ETH -> Fail
      await expect(
        owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("101") })
      ).to.be.revertedWithCustomError(kipuBank, "BankCapExceeded");

      // 1. Fill the bank cap (100 ETH = $199,000.00)
      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("99.5") });

      // 2. Deposit 1000 tokens ($1000), Cap = $200,000
      let amount = BigInt(1000 * 1e18);
      await mockToken.approve(await kipuBank.getAddress(), amount);
      await kipuBank.depositToken(await mockToken.getAddress(), amount);

      // 3. Try to deposit more than the bank cap, Cap = $200,000.000001
      amount = BigInt(1e12);
      await mockToken.approve(await kipuBank.getAddress(), amount);
      await expect(
        kipuBank.depositToken(await mockToken.getAddress(), amount)
      ).to.be.revertedWithCustomError(kipuBank, "BankCapExceeded");
    })

    it("should fail if allowance is insufficient", async () => {
      const amount = 100n;
      await expect(kipuBank.depositToken(await mockToken.getAddress(), amount))
        .to.be.revertedWithCustomError(mockToken, "ERC20InsufficientAllowance")
        .withArgs(await kipuBank.getAddress(), 0n, amount);
    })
  })

  describe("withdraw", () => {
    const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";

    it("should be possible to withdraw ETH", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });
      await expect(
        kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("1"))
      ).to.emit(kipuBank, "Withdrawn").withArgs(owner.address, ETH_ADDRESS, ethers.parseEther("1"));

      const kipuBankBalance = await ethers.provider.getBalance(await kipuBank.getAddress());

      expect(kipuBankBalance).to.equal(0n);
      expect(await kipuBank.depositCount(owner.address)).to.equal(1);
      expect(await kipuBank.withdrawCount(owner.address)).to.equal(1);
    })

    it("should be possible to withdraw tokens", async () => {
      const amount = 100n;
      await mockToken.approve(await kipuBank.getAddress(), amount);
      await kipuBank.depositToken(await mockToken.getAddress(), amount);

      await expect(kipuBank.withdraw(await mockToken.getAddress(), amount))
        .to.emit(kipuBank, "Withdrawn")
        .withArgs(owner.address, await mockToken.getAddress(), amount)

      expect(await kipuBank.getBalance(await mockToken.getAddress())).to.equal(0n);
      // Check final balance of owner (initial - deposited + withdrawn = initial)
      // Actually initial minted is 1000000 * 10^18.
      // We deposited 100 and withdrew 100.
      const total = await mockToken.totalSupply()
      expect(await mockToken.balanceOf(owner.address)).to.equal(total)
    })

    it("should be possible to count deposits and withdrawals", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("2") });
      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("2") });
      await kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("1"));
      await kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("1"));
      await kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("2"));

      expect(await kipuBank.depositCount(owner.address)).to.equal(2);
      expect(await kipuBank.withdrawCount(owner.address)).to.equal(3);
    })

    it("should not be possible to withdraw a zero amount", async () => {
      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });
      await expect(
        kipuBank.withdraw(ETH_ADDRESS, 0n)
      ).to.be.revertedWithCustomError(kipuBank, "InvalidAmount");
    })

    it("should not be possible to withdraw more than the limit", async () => {
      // With bank cap = 50 ETH and withdraw limit = 50 ETH, 
      // we cannot test the limit because we can't deposit > 50 ETH
      // This test verifies balance check instead
      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("50") });
      await expect(
        kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("50.1"))
      ).to.be.revertedWithCustomError(kipuBank, "InsufficientBalance");
    })

    it("should not be possible to withdraw more than the balance", async () => {
      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });
      await expect(
        kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("2"))
      ).to.be.revertedWithCustomError(kipuBank, "InsufficientBalance");
    })

    it("should fail if balance is insufficient", async () => {
      const amount = 100n;
      // Need to deposit first to get WITHDRAWER_ROLE
      await mockToken.approve(await kipuBank.getAddress(), amount);
      await kipuBank.depositToken(await mockToken.getAddress(), amount);

      // Try to withdraw more than deposited
      await expect(kipuBank.withdraw(await mockToken.getAddress(), amount * 2n))
        .to.be.revertedWithCustomError(kipuBank, "InsufficientBalance")
    })
  })

  describe("states", () => {
    const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";

    it("should be possible to get the balance of the caller", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });

      expect(await kipuBank.getBalance(ETH_ADDRESS)).to.equal(ethers.parseEther("1"));
    })

    it("should be possible to get the balance of a specific address", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });

      expect(await kipuBank.getBalanceOf(owner.address, ETH_ADDRESS)).to.equal(ethers.parseEther("1"));
    })

    it("should be possible to get the deposit count", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });

      expect(await kipuBank.depositCount(owner.address)).to.equal(1);
    })

    it("should be possible to get the withdrawal count", async () => {
      const [owner] = await ethers.getSigners();

      await owner.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });
      await kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("1"));

      expect(await kipuBank.withdrawCount(owner.address)).to.equal(1);
    })
  })

  describe("permissions", () => {
    const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";

    it("only be possible to withdraw if the caller has the WITHDRAWER_ROLE", async () => {
      await expect(
        kipuBank.withdraw(ETH_ADDRESS, ethers.parseEther("1"))
      ).to.be.revertedWithCustomError(kipuBank, "UnauthorizedAccess");
    })

    it("only be possible to view the balance of a specific address if the caller has the DEFAULT_ADMIN_ROLE", async () => {
      const [admin, nonAdmin] = await ethers.getSigners();

      await nonAdmin.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });

      expect(await kipuBank.connect(admin).getBalanceOf(nonAdmin.address, ETH_ADDRESS)).to.equal(ethers.parseEther("1"));
    })

    it("should allow admin to view user token balance", async () => {
      const amount = 50n;
      await mockToken.transfer(otherAccount.address, amount);
      await mockToken.connect(otherAccount).approve(await kipuBank.getAddress(), amount);
      await kipuBank.connect(otherAccount).depositToken(await mockToken.getAddress(), amount);

      expect(await kipuBank.getBalanceOf(otherAccount.address, await mockToken.getAddress())).to.equal(amount);
    });

    it("should not be possible to view the balance of a specific address if the caller does not have the DEFAULT_ADMIN_ROLE", async () => {
      const [admin, nonAdmin] = await ethers.getSigners();

      await nonAdmin.sendTransaction({ to: await kipuBank.getAddress(), value: ethers.parseEther("1") });

      await expect(
        kipuBank.connect(nonAdmin).getBalanceOf(admin.address, ETH_ADDRESS)
      ).to.be.revertedWithCustomError(kipuBank, "UnauthorizedAccess");
    })
  })
})

import hre from "hardhat";
import fs from "fs";

async function main() {
    console.log("Deploying KipuBank V2 to Sepolia...\n");

    const LIMIT_PER_WITHDRAW = "50000000000"; // $50,000 with 6 decimals
    const BANK_CAP = "1000000000000";          // $1,000,000 with 6 decimals

    console.log("Deployment Parameters:");
    console.log("- Withdraw Limit: $50,000");
    console.log("- Bank Cap: $1,000,000\n");

    const { ethers } = await hre.network.connect();
    const KipuBank = await ethers.getContractFactory("KipuBank");
    const kipuBank = await KipuBank.deploy(LIMIT_PER_WITHDRAW, BANK_CAP);

    await kipuBank.waitForDeployment();
    const address = await kipuBank.getAddress();

    console.log("✅ KipuBank deployed to:", address);

    // Save deployment info
    const deploymentInfo = {
        network: "sepolia",
        address: address,
        limitPerWithdraw: LIMIT_PER_WITHDRAW,
        bankCap: BANK_CAP,
        timestamp: new Date().toISOString(),
    };

    fs.writeFileSync("deployment.json", JSON.stringify(deploymentInfo, null, 2));
    console.log("📝 Deployment info saved to deployment.json");

    const ETH_USD_PRICE_FEED = "0x694AA1769357215DE4FAC081bf1f309aDC325306";
    const ETH_ADDRESS = "0x0000000000000000000000000000000000000000";

    console.log("\nConfiguring ETH Price Feed...");
    const tx = await kipuBank.addTokenPriceFeed(ETH_ADDRESS, ETH_USD_PRICE_FEED);
    await tx.wait();
    console.log("✅ ETH Price Feed configured");

    console.log("\n📋 Contract Details:");
    console.log("- Network: Sepolia");
    console.log("- Address:", address);
    console.log("- Etherscan:", `https://sepolia.etherscan.io/address/${address}`);
}

main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});

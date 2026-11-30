import assert from "node:assert/strict";

process.env.KRYPTOTRENDS_DB_PATH = ":memory:";
const { addTransaction, getTransactions } = await import("../alertsStore");

assert.equal(getTransactions().length, 0);

addTransaction({ symbol: "BTC", type: "BUY", amount: 1, price: 99_000, fee: 1_000, assetType: "crypto", isDemo: true });
assert.throws(
  () => addTransaction({ symbol: "ETH", type: "BUY", amount: 1, price: 1, fee: 0, assetType: "crypto", isDemo: true }),
  /brak wystarczających środków demo/i
);
assert.equal(getTransactions().length, 1);

addTransaction({ symbol: "BTC", type: "SELL", amount: 0.5, price: 10, fee: 0, assetType: "crypto", isDemo: true });
addTransaction({ symbol: "ETH", type: "BUY", amount: 1, price: 5, fee: 0, assetType: "crypto", isDemo: true });
addTransaction({ symbol: "PKO", type: "BUY", amount: 1, price: 100_000, fee: 0, assetType: "gpw", isDemo: true });
addTransaction({ symbol: "ETH", type: "BUY", amount: 1, price: 1_000_000, fee: 0, assetType: "crypto", isDemo: false });
assert.equal(getTransactions().length, 5);

console.log("ok - demo buys cannot exceed cash and asset classes have separate balances");

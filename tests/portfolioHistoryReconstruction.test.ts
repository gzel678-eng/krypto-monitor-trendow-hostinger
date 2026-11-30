import assert from "node:assert/strict";
import { reconstructCashHistory, reconstructDailyHistory } from "../src/utils/portfolioHistoryReconstruction";

const transactions = [
  { symbol: "BTC", type: "BUY" as const, amount: 2, price: 100, date: "2026-09-20T10:00:00.000Z", assetType: "crypto" as const, isDemo: false },
  { symbol: "ETH", type: "BUY" as const, amount: 1, price: 50, date: "2026-09-21T10:00:00.000Z", assetType: "crypto" as const, isDemo: false },
  { symbol: "BTC", type: "SELL" as const, amount: 2, price: 120, date: "2026-09-22T10:00:00.000Z", assetType: "crypto" as const, isDemo: false },
  { symbol: "BTC", type: "BUY" as const, amount: 100, price: 1, date: "2026-09-20T10:00:00.000Z", assetType: "crypto" as const, isDemo: true },
];

const result = reconstructDailyHistory(transactions, "BTC", "crypto", [
  { day: "2026-09-21", price: 110 },
  { day: "2026-09-22", price: 120 },
], "2026-09-23");

assert.deepEqual(result.map(({ timestamp, amount, price, portfolioSize }) => ({ timestamp, amount, price, portfolioSize })), [
  { timestamp: "2026-09-20T23:59:59.000Z", amount: 2, price: 100, portfolioSize: 1 },
  { timestamp: "2026-09-21T23:59:59.000Z", amount: 2, price: 110, portfolioSize: 2 },
  { timestamp: "2026-09-22T23:59:59.000Z", amount: 0, price: 0, portfolioSize: 2 },
]);
console.log("ok - historical reconstruction starts at purchase and applies sales without demo trades");

const demoTransactions = [
  { symbol: "BTC", type: "BUY" as const, amount: 2, price: 100, fee: 2, date: "2026-09-20T10:00:00.000Z", assetType: "crypto" as const, isDemo: true },
  { symbol: "BTC", type: "SELL" as const, amount: 1, price: 120, fee: 1, date: "2026-09-22T10:00:00.000Z", assetType: "crypto" as const, isDemo: true },
  { symbol: "BTC", type: "BUY" as const, amount: 3, price: 100, fee: 0, date: "2026-09-20T10:00:00.000Z", assetType: "crypto" as const, isDemo: false },
];
const cash = reconstructCashHistory(demoTransactions, "crypto", "2026-09-22");
assert.deepEqual(cash.map(({ amount, portfolioSize }) => ({ amount, portfolioSize })), [
  { amount: 99798, portfolioSize: 2 },
  { amount: 99798, portfolioSize: 2 },
  { amount: 99917, portfolioSize: 2 },
]);
const demoAsset = reconstructDailyHistory(demoTransactions, "BTC", "crypto", [
  { day: "2026-09-20", price: 100 },
  { day: "2026-09-21", price: 110 },
  { day: "2026-09-22", price: 120 },
], "2026-09-22", true);
assert.deepEqual(demoAsset.map(({ amount, portfolioSize }) => ({ amount, portfolioSize })), [
  { amount: 2, portfolioSize: 2 },
  { amount: 2, portfolioSize: 2 },
  { amount: 1, portfolioSize: 2 },
]);
console.log("ok - paper trading history includes virtual cash, fees and demo-only holdings");

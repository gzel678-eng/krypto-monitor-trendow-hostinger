import assert from "node:assert/strict";
import { getPortfolioChartCost, getPortfolioChartRange } from "../src/utils/portfolioChart";
import type { Transaction } from "../src/types";

const points = ["2024-01-01", "2025-01-01", "2025-01-31"].map((timestamp) => ({ timestamp, value: 100 }));
assert.deepEqual(getPortfolioChartRange(points, "all"), points);
assert.deepEqual(getPortfolioChartRange(points, 30), points.slice(1));
assert.deepEqual(getPortfolioChartRange([], 30), []);
const buy: Transaction = { id: "1", symbol: "BTC", type: "BUY", amount: 2, price: 10, fee: 2, date: "2024-01-01" };
const sell: Transaction = { ...buy, id: "2", type: "SELL", amount: 1, date: "2025-01-01" };
assert.deepEqual(getPortfolioChartCost(points, [sell, buy], 2).map(p => p.value), [44, 22, 22]);

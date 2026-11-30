import assert from "node:assert/strict";
import { buildPortfolioHistorySeries } from "../src/utils/portfolioHistory";
import type { PortfolioHistoryPoint } from "../src/types";

const points: PortfolioHistoryPoint[] = [
  { timestamp: "2026-09-25T10:00:00.000Z", assetType: "crypto", symbol: "BTC", amount: 1, price: 100, portfolioSize: 2 },
  { timestamp: "2026-09-25T10:01:00.000Z", assetType: "crypto", symbol: "BTC", amount: 1, price: 110, portfolioSize: 2 },
  { timestamp: "2026-09-25T10:01:00.000Z", assetType: "crypto", symbol: "ETH", amount: 2, price: 20, portfolioSize: 2 },
  { timestamp: "2026-09-25T10:02:00.000Z", assetType: "crypto", symbol: "__EMPTY__", amount: 0, price: 0, portfolioSize: 1 },
  { timestamp: "2026-09-25T10:01:00.000Z", assetType: "gpw", symbol: "PKO", amount: 1, price: 50, portfolioSize: 1 },
];

assert.deepEqual(buildPortfolioHistorySeries(points, "crypto", null, "USD", 4), [
  { timestamp: "2026-09-25T10:01:00.000Z", value: 150 },
  { timestamp: "2026-09-25T10:02:00.000Z", value: 0 },
]);
assert.deepEqual(buildPortfolioHistorySeries(points, "crypto", "ETH", "PLN", 4), [
  { timestamp: "2026-09-25T10:01:00.000Z", value: 160 },
]);
assert.deepEqual(buildPortfolioHistorySeries(points, "gpw", null, "USD", 4), [
  { timestamp: "2026-09-25T10:01:00.000Z", value: 12.5 },
]);
console.log("ok - portfolio history excludes incomplete totals, tracks individual assets and converts currency");

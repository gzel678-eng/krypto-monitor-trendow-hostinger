import assert from "node:assert/strict";
import { getVerifiedPrice } from "../src/utils/portfolioValuation";
import type { CryptoData } from "../src/types";

const assets = [
  { symbol: "BTC", price: 100_000, isSimulated: false },
  { symbol: "ETH", price: 3_000, isSimulated: true },
  { symbol: "SOL", price: Number.NaN, isSimulated: false },
  { symbol: "mWIG40", price: 7_500, isSimulated: false },
] as CryptoData[];

assert.equal(getVerifiedPrice(assets, "BTC"), 100_000);
assert.equal(getVerifiedPrice(assets, "ETH"), null);
assert.equal(getVerifiedPrice(assets, "SOL"), null);
assert.equal(getVerifiedPrice(assets, "ADA"), null);
assert.equal(getVerifiedPrice(assets, "MWIG40"), 7_500);
console.log("ok - portfolio valuation excludes simulated and missing prices");

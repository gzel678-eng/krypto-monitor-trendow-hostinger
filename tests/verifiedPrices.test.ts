import assert from "node:assert/strict";
import { buildVerifiedPriceMap } from "../marketData";

const prices = buildVerifiedPriceMap([
  { symbol: "BTC", price: 100_000, isSimulated: false },
  { symbol: "ETH", price: 3_000, isSimulated: true },
  { symbol: "SOL", price: Number.NaN, isSimulated: false },
]);

assert.deepEqual([...prices.entries()], [["BTC", 100_000]]);
console.log("ok - only verified prices reach alert evaluation");

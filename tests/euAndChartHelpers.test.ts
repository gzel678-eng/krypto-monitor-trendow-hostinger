import assert from "node:assert/strict";
import { toYahooEquitySymbol, CRYPTO_INDEX_BASKET } from "../marketData";
import { getAssetCurrencyFormat } from "../src/utils/assetFormat";
import { toHeikinAshi, alignCompareSeries } from "../src/utils/chartHelpers";

// 1. Yahoo symbol mapping for GPW, Germany (Xetra), UK (LSE), and indices
assert.equal(toYahooEquitySymbol("KGH"), "KGH.WA");
assert.equal(toYahooEquitySymbol("WIG20"), "WIG20.WA");
assert.equal(toYahooEquitySymbol("SAP.DE"), "SAP.DE");
assert.equal(toYahooEquitySymbol("SHEL.L"), "SHEL.L");
assert.equal(toYahooEquitySymbol("DAX"), "^GDAXI");
assert.equal(toYahooEquitySymbol("FTSE100"), "^FTSE");
console.log("ok - toYahooEquitySymbol maps GPW, Xetra, LSE and indices");

// 2. Currency formatting across Crypto, CRYPTO-INDEX, GPW, and EU
assert.deepEqual(getAssetCurrencyFormat("BTC", "crypto"), { prefix: "$", suffix: "", code: "USD" });
assert.deepEqual(getAssetCurrencyFormat("CRYPTO-INDEX", "crypto"), { prefix: "", suffix: " pkt", code: "USD" });
assert.deepEqual(getAssetCurrencyFormat("KGH", "gpw"), { prefix: "", suffix: " zł", code: "PLN" });
assert.deepEqual(getAssetCurrencyFormat("SAP.DE", "eu"), { prefix: "", suffix: " €", code: "EUR" });
assert.deepEqual(getAssetCurrencyFormat("SHEL.L", "eu"), { prefix: "", suffix: " £", code: "GBP" });
assert.deepEqual(getAssetCurrencyFormat("DAX", "eu"), { prefix: "", suffix: " pkt", code: "EUR" });
console.log("ok - getAssetCurrencyFormat handles crypto, CRYPTO-INDEX, GPW and EU currencies");

// 3. CRYPTO_INDEX_BASKET weights sum to 1.0
const totalWeight = CRYPTO_INDEX_BASKET.reduce((s, item) => s + item.weight, 0);
assert.ok(Math.abs(totalWeight - 1) < 1e-9, `Expected basket weights to sum to 1, got ${totalWeight}`);
console.log("ok - CRYPTO_INDEX_BASKET weights sum to 100%");

// 4. Heikin-Ashi candle transformation
const sampleBars = [
  { time: 1000, open: 100, high: 110, low: 95, close: 105, volume: 500 },
  { time: 2000, open: 105, high: 120, low: 102, close: 115, volume: 800 },
];
const ha = toHeikinAshi(sampleBars);
assert.equal(ha.length, 2);
assert.equal(ha[0].close, (100 + 110 + 95 + 105) / 4);
assert.equal(ha[1].open, (ha[0].open + ha[0].close) / 2);
assert.ok(ha[1].high >= Math.max(ha[1].open, ha[1].close));
assert.ok(ha[1].low <= Math.min(ha[1].open, ha[1].close));
console.log("ok - toHeikinAshi computes smoothed OHLC bars accurately");

// 5. Benchmark compare alignment
const aligned = alignCompareSeries(sampleBars, [900, 1500, 2000], [50, 55, 60]);
assert.deepEqual(aligned, [
  { time: 1000, value: 50 },
  { time: 2000, value: 60 },
]);
console.log("ok - alignCompareSeries aligns benchmark prices to main chart timestamps");

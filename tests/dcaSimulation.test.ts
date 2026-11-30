import assert from "node:assert/strict";
import { simulateDca } from "../src/utils/dcaSimulation";

const parameters = {
  baseAmount: 100,
  frequency: 1,
  rsiOversold: 35,
  rsiPanic: 25,
  rsiOverbought: 65,
  rsiFomo: 75,
  emaOffsetPct: 15,
};

assert.equal(simulateDca(Array(29).fill(100), parameters), null);

const flat = simulateDca(Array(40).fill(100), parameters);
assert.ok(flat);
assert.equal(flat.stdInvested, 4000);
assert.equal(flat.stdProfit, 0);
assert.ok(Math.abs(flat.smartInvested + flat.smartCash - flat.stdInvested) < 1e-8);
assert.ok(Math.abs(flat.smartValue - flat.stdInvested) < 1e-8);
assert.ok(Math.abs(flat.smartProfit) < 1e-8);
assert.ok(flat.smartCash > 0);

const falling = simulateDca(Array.from({ length: 60 }, (_, index) => 160 - index), parameters);
assert.ok(falling);
let spent = 0;
falling.purchasePoints.forEach((point, index) => {
  spent += point.smartPurchase;
  assert.ok(spent <= (index + 1) * parameters.baseAmount + 1e-8);
  assert.ok(point.smartCumValue >= 0);
});
assert.ok(Math.abs(falling.smartInvested + falling.smartCash - falling.stdInvested) < 1e-8);
assert.ok(Math.abs(falling.smartProfitPct - falling.smartProfit / falling.stdInvested * 100) < 1e-8);

console.log("ok - DCA strategies use the same contributions and Smart DCA cannot spend future cash");

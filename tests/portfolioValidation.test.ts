import assert from "node:assert/strict";
import { normalizeAlertInput, normalizeTransactionInput } from "../portfolioValidation";

function test(name: string, fn: () => void) {
  try {
    fn();
    console.log(`ok - ${name}`);
  } catch (error) {
    console.error(`not ok - ${name}`);
    throw error;
  }
}

test("normalizeTransactionInput rejects SELL above current holding", () => {
  const result = normalizeTransactionInput(
    {
      symbol: "btc",
      type: "SELL",
      amount: "2",
      price: "100000",
      fee: "0",
      assetType: "crypto",
      isDemo: false,
    },
    { currentHoldingAmount: 1.25 }
  );

  assert.equal(result.success, false);
  if (!result.success) {
    assert.match(result.error, /exceeds current holding/i);
  }
});

test("normalizeTransactionInput accepts valid BUY and normalizes fields", () => {
  const result = normalizeTransactionInput({
    symbol: " eth ",
    type: "BUY",
    amount: "1.5",
    price: "2500",
    fee: "",
    assetType: "crypto",
    isDemo: true,
    notes: "plan",
    emotion: "CALM",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.value, {
      symbol: "ETH",
      type: "BUY",
      amount: 1.5,
      price: 2500,
      fee: 0,
      assetType: "crypto",
      isDemo: true,
      notes: "plan",
      emotion: "CALM",
    });
  }
});

test("normalizeTransactionInput rejects invalid numeric values", () => {
  const result = normalizeTransactionInput({
    symbol: "SOL",
    type: "BUY",
    amount: "-1",
    price: "NaN",
  });

  assert.equal(result.success, false);
});

test("normalizeAlertInput rejects invalid condition and target price", () => {
  const result = normalizeAlertInput({
    symbol: "BTC",
    targetPrice: "0",
    condition: "OVER",
  });

  assert.equal(result.success, false);
});

test("normalizeAlertInput accepts valid RSI alert and normalizes fields", () => {
  const result = normalizeAlertInput({
    symbol: " eth ",
    targetPrice: "70",
    condition: "ABOVE",
    assetType: "crypto",
    alertType: "RSI",
    interval: "24H",
    indicatorPeriod: "14",
  });

  assert.equal(result.success, true);
  if (result.success) {
    assert.deepEqual(result.value, {
      symbol: "ETH",
      targetPrice: 70,
      condition: "ABOVE",
      assetType: "crypto",
      alertType: "RSI",
      interval: "24H",
      indicatorPeriod: 14,
    });
  }
});

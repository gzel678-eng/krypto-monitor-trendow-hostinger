import { calculateEMAForDCA, calculateRSIForDCA } from "./technicalIndicators";

export interface DcaParameters {
  baseAmount: number;
  frequency: number;
  rsiOversold: number;
  rsiPanic: number;
  rsiOverbought: number;
  rsiFomo: number;
  emaOffsetPct: number;
}

export function simulateDca(historicalPrices: number[], parameters: DcaParameters) {
  if (historicalPrices.length < 30) return null;

  const { baseAmount, frequency, rsiOversold, rsiPanic, rsiOverbought, rsiFomo, emaOffsetPct } = parameters;
  const rsi14 = calculateRSIForDCA(historicalPrices, 14);
  const ema200 = calculateEMAForDCA(historicalPrices, 200);
  let contributed = 0;
  let stdTokens = 0;
  let smartInvested = 0;
  let smartTokens = 0;
  let smartCash = 0;
  const purchasePoints: Array<{
    index: number;
    price: number;
    stdPurchase: number;
    smartPurchase: number;
    multiplier: number;
    stdCumValue: number;
    smartCumValue: number;
  }> = [];

  for (let i = 0; i < historicalPrices.length; i++) {
    if (i % frequency !== 0) continue;
    const price = historicalPrices[i];
    if (!Number.isFinite(price) || price <= 0) continue;

    contributed += baseAmount;
    stdTokens += baseAmount / price;
    smartCash += baseAmount;

    const rsi = rsi14[i] ?? 50;
    const ema = ema200[i] ?? price;
    let multiplier = 1;
    if (rsi < rsiPanic) multiplier = 2;
    else if (rsi < rsiOversold) multiplier = 1.5;
    else if (rsi > rsiFomo) multiplier = 0.25;
    else if (rsi > rsiOverbought) multiplier = 0.5;
    if (price > ema * (1 + emaOffsetPct / 100)) multiplier = 0;

    const smartPurchase = Math.min(baseAmount * multiplier, smartCash);
    smartCash -= smartPurchase;
    smartInvested += smartPurchase;
    smartTokens += smartPurchase / price;
    purchasePoints.push({
      index: i,
      price,
      stdPurchase: baseAmount,
      smartPurchase,
      multiplier,
      stdCumValue: stdTokens * price,
      smartCumValue: smartTokens * price + smartCash,
    });
  }

  const currentPrice = [...historicalPrices].reverse().find((price) => Number.isFinite(price) && price > 0) ?? 1;
  const stdValue = stdTokens * currentPrice;
  const smartAssetValue = smartTokens * currentPrice;
  const smartValue = smartAssetValue + smartCash;
  const stdProfit = stdValue - contributed;
  const smartProfit = smartValue - contributed;

  return {
    stdInvested: contributed,
    stdValue,
    stdAvgPrice: stdTokens > 0 ? contributed / stdTokens : 0,
    stdProfit,
    stdProfitPct: contributed > 0 ? (stdProfit / contributed) * 100 : 0,
    smartInvested,
    smartCash,
    smartAssetValue,
    smartValue,
    smartAvgPrice: smartTokens > 0 ? smartInvested / smartTokens : 0,
    smartProfit,
    smartProfitPct: contributed > 0 ? (smartProfit / contributed) * 100 : 0,
    purchaseCount: purchasePoints.length,
    currentPrice,
    purchasePoints,
  };
}

/*
  Centralized technical indicator utilities for both frontend and backend.
  Provides EMA, SMA, RSI, Bollinger Bands, MACD, and DCA-specific variants.
  Also includes backtest helper functions used in server.ts.
*/

// Simple Moving Average
export function calculateSMA(prices: number[], period: number): number[] {
  const result: number[] = [];
  for (let i = 0; i < prices.length; i++) {
    if (i < period - 1) {
      result.push(0);
    } else {
      const sum = prices.slice(i - period + 1, i + 1).reduce((a, b) => a + b, 0);
      result.push(sum / period);
    }
  }
  return result;
}

// Exponential Moving Average (EMA)
export function calculateEMA(prices: number[], period: number): number[] {
  if (prices.length < period) {
    if (prices.length < 2) return Array(prices.length).fill(prices[0] || 0);
    const fallbackPeriod = Math.min(50, Math.max(5, Math.floor(prices.length / 3)));
    return calculateEMA(prices, fallbackPeriod);
  }
  const ema: number[] = [];
  if (prices.length === 0) return ema;
  const k = 2 / (period + 1);
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += prices[i];
  }
  const sma = sum / period;
  for (let i = 0; i < prices.length; i++) {
    if (i < period - 1) {
      ema.push(prices[i]);
    } else if (i === period - 1) {
      ema.push(sma);
    } else {
      const val = prices[i] * k + ema[i - 1] * (1 - k);
      ema.push(val);
    }
  }
  return ema;
}

// Relative Strength Index (RSI)
export function calculateRSI(prices: number[], period = 14): number[] {
  const rsi: number[] = [];
  if (prices.length < period + 1) {
    for (let i = 0; i < prices.length; i++) rsi.push(50);
    return rsi;
  }
  // initial average gain/loss
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const change = prices[i] - prices[i - 1];
    if (change > 0) avgGain += change;
    else avgLoss += Math.abs(change);
  }
  avgGain /= period;
  avgLoss /= period;
  const firstRS = avgLoss === 0 ? 100 : avgGain / avgLoss;
  // fill early period with neutral 50
  for (let i = 0; i < period; i++) rsi.push(50);
  rsi.push(parseFloat((100 - 100 / (1 + firstRS)).toFixed(2)));

  // subsequent values
  for (let i = period + 1; i < prices.length; i++) {
    const change = prices[i] - prices[i - 1];
    const gain = change > 0 ? change : 0;
    const loss = change < 0 ? Math.abs(change) : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    if (avgLoss === 0) rsi.push(100);
    else {
      const rs = avgGain / avgLoss;
      rsi.push(parseFloat((100 - 100 / (1 + rs)).toFixed(2)));
    }
  }
  return rsi;
}

// Bollinger Bands
export interface BollingerBand { upper: number; middle: number; lower: number; }
export function calculateBollingerBands(prices: number[], period = 20, multiplier = 2): BollingerBand[] {
  const bands: BollingerBand[] = [];
  for (let i = 0; i < prices.length; i++) {
    if (i < period - 1) {
      bands.push({ upper: 0, middle: 0, lower: 0 });
      continue;
    }
    const slice = prices.slice(i - period + 1, i + 1);
    const sum = slice.reduce((a, b) => a + b, 0);
    const mean = sum / period;
    const variance = slice.reduce((a, b) => a + Math.pow(b - mean, 2), 0) / period;
    const stdDev = Math.sqrt(variance);
    bands.push({
      middle: mean,
      upper: mean + multiplier * stdDev,
      lower: mean - multiplier * stdDev,
    });
  }
  return bands;
}

// MACD
export interface MACDResult { macd: number; signal: number; histogram: number; }
export function calculateMACD(prices: number[], fastPeriod = 12, slowPeriod = 26, signalPeriod = 9): MACDResult[] {
  const fastEMA = calculateEMA(prices, fastPeriod);
  const slowEMA = calculateEMA(prices, slowPeriod);
  const macdLine = fastEMA.map((v, i) => v - slowEMA[i]);
  const signalLine = calculateEMA(macdLine, signalPeriod);
  return macdLine.map((macd, i) => ({ macd, signal: signalLine[i], histogram: macd - signalLine[i] }));
}

export function calculateMACDSeries(prices: number[], fastPeriod = 12, slowPeriod = 26, signalPeriod = 9) {
  const macd = calculateMACD(prices, fastPeriod, slowPeriod, signalPeriod);
  return {
    macdLine: macd.map((m) => m.macd),
    signalLine: macd.map((m) => m.signal),
    histogram: macd.map((m) => m.histogram),
  };
}

// DCA‑specific helpers (aliases)
export const calculateRSIForDCA = calculateRSI;
export const calculateEMAForDCA = calculateEMA;

// Backtest helpers (re‑use generic implementations)
export function calculateBacktestRSI(prices: number[], period = 14): number[] {
  return calculateRSI(prices, period);
}
export function calculateBacktestEMA(prices: number[], period = 200): number[] {
  return calculateEMA(prices, period);
}

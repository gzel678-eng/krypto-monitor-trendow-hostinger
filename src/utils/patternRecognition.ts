export interface Candle {
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface DetectedPattern {
  name: string;
  type: "bullish" | "bearish" | "neutral";
  description: string;
  index: number;
}

export function reconstructCandles(prices: number[]): Candle[] {
  if (prices.length === 0) return [];
  return prices.map((closePrice, idx) => {
    const prevClose = prices[idx - 1] ?? closePrice;
    const openPrice = prevClose;
    const seed = Math.sin(idx) * 10000;
    const pseudoRand = seed - Math.floor(seed);
    const volatility = 0.006;
    
    const highPrice = Math.max(openPrice, closePrice) * (1 + pseudoRand * volatility);
    const lowPrice = Math.min(openPrice, closePrice) * (1 - (1 - pseudoRand) * volatility);
    
    return {
      open: parseFloat(openPrice.toFixed(4)),
      high: parseFloat(highPrice.toFixed(4)),
      low: parseFloat(lowPrice.toFixed(4)),
      close: parseFloat(closePrice.toFixed(4)),
    };
  });
}

export function detectPatterns(
  prices: number[],
  opens?: number[],
  highs?: number[],
  lows?: number[]
): DetectedPattern[] {
  let candles: Candle[];
  if (
    opens &&
    highs &&
    lows &&
    opens.length === prices.length &&
    highs.length === prices.length &&
    lows.length === prices.length
  ) {
    candles = prices.map((close, idx) => ({
      open: opens[idx],
      high: highs[idx],
      low: lows[idx],
      close: close,
    }));
  } else {
    candles = reconstructCandles(prices);
  }
  const patterns: DetectedPattern[] = [];
  if (candles.length < 5) return [];

  // 1. Candlestick patterns (check recent candles)
  for (let i = 1; i < candles.length; i++) {
    const prev = candles[i - 1];
    const curr = candles[i];

    const body = Math.abs(curr.close - curr.open);
    const prevBody = Math.abs(prev.close - prev.open);
    
    const upperShadow = curr.high - Math.max(curr.open, curr.close);
    const lowerShadow = Math.min(curr.open, curr.close) - curr.low;

    // A. Hammer (Młot) - Bullish
    if (lowerShadow > 2 * body && upperShadow < 0.2 * body && body > 0) {
      // Occurs after drop
      patterns.push({
        name: "Młot (Hammer)",
        type: "bullish",
        description: "Długi dolny cień wskazuje na odrzucenie niższych cen przez kupujących. Sygnał wzrostowy.",
        index: i,
      });
    }

    // B. Shooting Star (Spadająca Gwiazda) - Bearish
    if (upperShadow > 2 * body && lowerShadow < 0.2 * body && body > 0) {
      patterns.push({
        name: "Spadająca Gwiazda",
        type: "bearish",
        description: "Długi górny cień wskazuje na presję sprzedających po silnym wzroście. Sygnał spadkowy.",
        index: i,
      });
    }

    // C. Bullish Engulfing (Objęcie Hossy)
    if (prev.close < prev.open && curr.close > curr.open && curr.close >= prev.open && curr.open <= prev.close) {
      patterns.push({
        name: "Objęcie Hossy",
        type: "bullish",
        description: "Zielony korpus świecy całkowicie zakrywa poprzedni czerwony korpus. Silne odwrócenie w górę.",
        index: i,
      });
    }

    // D. Bearish Engulfing (Objęcie Bessy)
    if (prev.close > prev.open && curr.close < curr.open && curr.close <= prev.open && curr.open >= prev.close) {
      patterns.push({
        name: "Objęcie Bessy",
        type: "bearish",
        description: "Czerwony korpus świecy całkowicie zakrywa poprzedni zielony korpus. Silne odwrócenie w dół.",
        index: i,
      });
    }
  }

  // 2. Chart patterns: Double Top & Double Bottom (simplified swing point analysis)
  const windowSize = 5;
  const swings: { idx: number; val: number; type: "high" | "low" }[] = [];

  for (let i = windowSize; i < prices.length - windowSize; i++) {
    const val = prices[i];
    const leftSlice = prices.slice(i - windowSize, i);
    const rightSlice = prices.slice(i + 1, i + windowSize + 1);

    const isHigh = val > Math.max(...leftSlice) && val > Math.max(...rightSlice);
    const isLow = val < Math.min(...leftSlice) && val < Math.min(...rightSlice);

    if (isHigh) swings.push({ idx: i, val, type: "high" });
    if (isLow) swings.push({ idx: i, val, type: "low" });
  }

  // Detect Double Top (2 high swings with similar values)
  const highSwings = swings.filter((s) => s.type === "high");
  for (let h = 1; h < highSwings.length; h++) {
    const h1 = highSwings[h - 1];
    const h2 = highSwings[h];
    const diffPct = Math.abs(h1.val - h2.val) / h1.val;
    if (diffPct < 0.015 && (h2.idx - h1.idx) > 4) {
      patterns.push({
        name: "Podwójny Szczyt (Double Top)",
        type: "bearish",
        description: "Dwa lokalne maksima na zbliżonym poziomie. Silny opór, zapowiedź spadków.",
        index: h2.idx,
      });
    }
  }

  // Detect Double Bottom (2 low swings with similar values)
  const lowSwings = swings.filter((s) => s.type === "low");
  for (let l = 1; l < lowSwings.length; l++) {
    const l1 = lowSwings[l - 1];
    const l2 = lowSwings[l];
    const diffPct = Math.abs(l1.val - l2.val) / l1.val;
    if (diffPct < 0.015 && (l2.idx - l1.idx) > 4) {
      patterns.push({
        name: "Podwójne Dno (Double Bottom)",
        type: "bullish",
        description: "Dwa lokalne minima na zbliżonym poziomie. Silne wsparcie, zapowiedź odbicia w górę.",
        index: l2.idx,
      });
    }
  }

  return patterns;
}

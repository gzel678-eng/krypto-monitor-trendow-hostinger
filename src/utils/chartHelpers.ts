export interface OhlcBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Converts standard OHLC candles into Heikin-Ashi smoothed candles.
 */
export function toHeikinAshi(bars: OhlcBar[]): OhlcBar[] {
  if (bars.length === 0) return [];
  const result: OhlcBar[] = [];
  for (let i = 0; i < bars.length; i++) {
    const bar = bars[i];
    const haClose = (bar.open + bar.high + bar.low + bar.close) / 4;
    const prev = result[i - 1];
    const haOpen = prev ? (prev.open + prev.close) / 2 : (bar.open + bar.close) / 2;
    const haHigh = Math.max(bar.high, haOpen, haClose);
    const haLow = Math.min(bar.low, haOpen, haClose);
    result.push({
      time: bar.time,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
      volume: bar.volume,
    });
  }
  return result;
}

/**
 * Aligns a benchmark price series to the main chart's timestamps using last-known-value lookup.
 */
export function alignCompareSeries(
  mainBars: OhlcBar[],
  compareTimestamps: number[],
  comparePrices: number[]
): Array<{ time: number; value: number }> {
  if (mainBars.length === 0 || comparePrices.length === 0) return [];

  const points: Array<{ time: number; price: number }> = [];
  for (let i = 0; i < comparePrices.length; i++) {
    const t = compareTimestamps[i];
    const p = comparePrices[i];
    if (Number.isFinite(t) && Number.isFinite(p) && p > 0) {
      points.push({ time: t, price: p });
    }
  }
  points.sort((a, b) => a.time - b.time);
  if (points.length === 0) return [];

  const aligned: Array<{ time: number; value: number }> = [];
  let ptr = 0;
  for (const bar of mainBars) {
    while (ptr + 1 < points.length && points[ptr + 1].time <= bar.time) {
      ptr++;
    }
    if (points[ptr].time <= bar.time || ptr === 0) {
      aligned.push({ time: bar.time, value: points[ptr].price });
    }
  }
  return aligned;
}

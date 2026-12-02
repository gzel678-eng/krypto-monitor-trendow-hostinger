import type { PortfolioHistoryPoint, AssetType } from "../types";

export function buildPortfolioHistorySeries(
  points: PortfolioHistoryPoint[],
  assetType: AssetType,
  symbol: string | null,
  currency: "PLN" | "USD",
  usdPlnRate: number,
): Array<{ timestamp: string; value: number }> {
  const grouped = new Map<string, { value: number; count: number; expected: number }>();
  for (const point of points) {
    if (point.assetType !== assetType || (symbol && point.symbol !== symbol)) continue;
    const item = grouped.get(point.timestamp) || { value: 0, count: 0, expected: point.portfolioSize };
    item.value += point.amount * point.price;
    item.count += 1;
    grouped.set(point.timestamp, item);
  }
  const rate = Number.isFinite(usdPlnRate) && usdPlnRate > 0 ? usdPlnRate : 1;
  const factor = assetType === "crypto" && currency === "PLN" ? rate : assetType === "gpw" && currency === "USD" ? 1 / rate : 1;
  return [...grouped]
    .filter(([, item]) => symbol || item.count === item.expected)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([timestamp, item]) => ({ timestamp, value: item.value * factor }));
}

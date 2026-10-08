import type { CryptoData } from "../types";

export function getVerifiedPrice(assets: CryptoData[], symbol: string): number | null {
  const asset = assets.find((item) => item.symbol.toUpperCase() === symbol.toUpperCase());
  return asset && !asset.isSimulated && Number.isFinite(asset.price) && asset.price > 0
    ? asset.price
    : null;
}

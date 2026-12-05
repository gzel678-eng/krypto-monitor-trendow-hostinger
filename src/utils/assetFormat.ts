import { AssetType, CryptoData } from "../types";

export function getAssetCurrencyFormat(
  assetOrSymbol: Pick<CryptoData, "symbol" | "assetType" | "currency" | "indexCategory"> | string,
  fallbackAssetType: AssetType = "crypto"
): { prefix: string; suffix: string; code: "USD" | "PLN" | "EUR" | "GBP" } {
  const symbol = typeof assetOrSymbol === "string" ? assetOrSymbol : assetOrSymbol.symbol;
  const assetType =
    typeof assetOrSymbol === "string"
      ? fallbackAssetType
      : assetOrSymbol.assetType ?? fallbackAssetType;

  if (assetType === "gpw") {
    return { prefix: "", suffix: " zł", code: "PLN" };
  }

  if (assetType === "eu") {
    const upper = symbol.toUpperCase();
    const isIndex =
      (typeof assetOrSymbol !== "string" && assetOrSymbol.indexCategory === "index") ||
      ["DAX", "MDAX", "FTSE100", "FTSE250", "EUROSTOXX50"].includes(upper);
    const currency =
      typeof assetOrSymbol !== "string" && assetOrSymbol.currency
        ? assetOrSymbol.currency
        : upper.endsWith(".L") || upper.startsWith("FTSE")
          ? "GBP"
          : "EUR";

    if (isIndex) {
      return { prefix: "", suffix: " pkt", code: currency };
    }
    return {
      prefix: "",
      suffix: currency === "GBP" ? " £" : " €",
      code: currency,
    };
  }

  const upper = symbol.toUpperCase();
  const isCryptoIndex =
    upper === "CRYPTO-INDEX" ||
    (assetType === "crypto" && typeof assetOrSymbol !== "string" && assetOrSymbol.indexCategory === "index");
  if (isCryptoIndex) {
    return { prefix: "", suffix: " pkt", code: "USD" };
  }

  return { prefix: "$", suffix: "", code: "USD" };
}

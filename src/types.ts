export type AssetType = "crypto" | "gpw" | "eu";
export type ExchangeId = "BINANCE" | "GPW" | "XETRA" | "LSE";

export interface CryptoData {
  id: string;
  name: string;
  symbol: string;
  price: number;
  change24h: number;
  high24h: number;
  low24h: number;
  volume: number;
  sparkline: number[];
  assetType?: AssetType;
  exchange?: ExchangeId;
  currency?: "USD" | "PLN" | "EUR" | "GBP";
  indexCategory?: string;
  isSimulated?: boolean;
}

export interface PriceAlert {
  id: string;
  symbol: string;
  targetPrice: number;
  condition: "ABOVE" | "BELOW";
  isActive: boolean;
  createdAt: string;
  triggeredAt?: string;
  assetType?: AssetType;

  // Advanced indicator alert fields
  alertType?: "PRICE" | "RSI" | "EMA";
  interval?: string; // e.g. "1H", "24H", "7D"
  indicatorPeriod?: number; // e.g. 14, 50, 200
  triggerValue?: number; // price or indicator value at trigger time
}

export interface PortfolioCoin {
  symbol: string;
  amount: number;
  averageBuyPrice: number;
  assetType?: AssetType;
}

export interface PortfolioHistoryPoint {
  timestamp: string;
  assetType: AssetType;
  symbol: string;
  amount: number;
  price: number;
  portfolioSize: number;
  source?: "live" | "reconstructed" | null;
}


export interface SearchTrendResult {
  keyword: string;
  analysis: string;
  sources: { title: string; url: string }[];
  timestamp: string;
}

export interface NotificationLog {
  id: string;
  title: string;
  body: string;
  timestamp: string;
  type: "price_alert" | "portfolio" | "trend" | "system" | "news";
}

export interface MarketNewsItem {
  id: string;
  title: string;
  summary: string;
  source: string;
  url?: string;
  category: "Krypto" | "Giełda" | "Europa" | "Globalne";
  sentiment: "bullish" | "bearish" | "neutral";
  timestamp: string;
}

export interface ExpertOpinion {
  name: string;
  title: string;
  stance: "KUPUJ" | "SPRZEDAJ" | "WSTRZYMAJ SIĘ";
  comment: string;
  url?: string;
}

export interface ExpertConsensus {
  symbol: string;
  recommendation: "KUPUJ" | "SPRZEDAJ" | "WSTRZYMAJ SIĘ";
  score: number; // 0 to 100 representing buy bias intensity
  breakdown: {
    buy: number;
    hold: number;
    sell: number;
  };
  opinions: ExpertOpinion[];
  aiReasoning?: string;
  sources?: { title: string; url: string }[];
  timestamp: string;
}

export interface Transaction {
  id: string;
  symbol: string;
  type: "BUY" | "SELL";
  amount: number;
  price: number;
  fee: number;
  date: string;
  assetType?: AssetType;
  isDemo?: boolean;
  notes?: string;
  emotion?: "CALM" | "FOMO" | "GREED" | "FEAR" | "PANIC";
}

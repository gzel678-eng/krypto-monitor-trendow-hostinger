import React from "react";
import { CryptoData, AssetType } from "../types";
import { TrendingUp, TrendingDown, Bell, Zap, RefreshCw, Plus, BookOpen } from "lucide-react";
import { AssetIcon } from "./AssetIcon";
import { getAssetCurrencyFormat } from "../utils/assetFormat";
import { IndexGuideModal } from "./IndexGuideModal";

interface CryptoListProps {
  coins: CryptoData[];
  onSelectCoin: (coin: CryptoData) => void;
  selectedSymbol: string;
  onQuickAlert: (symbol: string, currentPrice: number) => void;
  onRefresh: () => void;
  isRefreshing: boolean;
  activeAssetTab: AssetType;
  setActiveAssetTab: (tab: AssetType) => void;
  onQuickBuy?: (symbol: string, currentPrice: number) => void;
}

export const CryptoList: React.FC<CryptoListProps> = ({
  coins,
  onSelectCoin,
  selectedSymbol,
  onQuickAlert,
  onRefresh,
  isRefreshing,
  activeAssetTab,
  setActiveAssetTab,
  onQuickBuy,
}) => {
  const [gpwFilter, setGpwFilter] = React.useState<"all" | "wig20" | "mwig40" | "swig80" | "ncindex" | "index">("all");
  const [euFilter, setEuFilter] = React.useState<"all" | "index" | "dax" | "mdax" | "ftse100" | "ftse250" | "etf">("all");
  const [searchQuery, setSearchQuery] = React.useState<string>("");
  const [showIndexGuide, setShowIndexGuide] = React.useState<boolean>(false);

  // Safe helper to render custom SVG Sparklines
  const renderSparkline = (points: number[], isPositive: boolean) => {
    if (points.length < 2) return null;
    const width = 120;
    const height = 40;
    const min = Math.min(...points);
    const max = Math.max(...points);
    const range = max - min === 0 ? 1 : max - min;

    const pathData = points
      .map((val, idx) => {
        const x = (idx / (points.length - 1)) * width;
        const y = height - ((val - min) / range) * height * 0.8 - height * 0.1; // 10% vertical padding
        return `${idx === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");

    return (
      <svg width={width} height={height} className="overflow-visible">
        <path
          d={pathData}
          fill="none"
          stroke={isPositive ? "#10b981" : "#ef4444"}
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  };

  const isGpw = activeAssetTab === "gpw";
  const isEu = activeAssetTab === "eu";
  const isEquity = isGpw || isEu;
  const borderBg = isGpw ? "bg-emerald-500" : isEu ? "bg-cyan-500" : "bg-indigo-500";
  const borderSelectedLeft = isGpw
    ? "bg-emerald-950/15 border-l-2 border-emerald-500 shadow-[inset_4px_0_12px_rgba(16,185,129,0.05)]"
    : isEu
      ? "bg-cyan-950/15 border-l-2 border-cyan-500 shadow-[inset_4px_0_12px_rgba(56,189,248,0.05)]"
      : "bg-indigo-950/15 border-l-2 border-indigo-500 shadow-[inset_4px_0_12px_rgba(99,102,241,0.05)]";
  const hoverBtnColorAlert = isGpw
    ? "hover:bg-emerald-600 hover:border-emerald-500"
    : isEu
      ? "hover:bg-cyan-600 hover:border-cyan-500"
      : "hover:bg-indigo-600 hover:border-indigo-500";
  const hoverBtnColorAnal = hoverBtnColorAlert;

  const filteredCoins = coins.filter((coin) => {
    const matchesSearch = coin.symbol.toLowerCase().includes(searchQuery.toLowerCase()) ||
                          coin.name.toLowerCase().includes(searchQuery.toLowerCase());
    if (!matchesSearch) return false;

    if (isGpw && gpwFilter !== "all") {
      if (gpwFilter === "index") {
        return coin.indexCategory === "index";
      }
      if (gpwFilter === "wig20") {
        return coin.indexCategory === "wig20" || coin.symbol === "WIG20";
      }
      if (gpwFilter === "mwig40") {
        return coin.indexCategory === "mwig40" || coin.symbol === "mWIG40";
      }
      if (gpwFilter === "swig80") {
        return coin.indexCategory === "swig80" || coin.symbol === "sWIG80";
      }
      if (gpwFilter === "ncindex") {
        return coin.indexCategory === "ncindex" || coin.symbol === "NCIndex";
      }
    }

    if (isEu && euFilter !== "all") {
      if (euFilter === "index") return coin.indexCategory === "index";
      if (euFilter === "dax") return coin.indexCategory === "dax" || coin.symbol === "DAX";
      if (euFilter === "mdax") return coin.indexCategory === "mdax" || coin.symbol === "MDAX";
      if (euFilter === "ftse100") return coin.indexCategory === "ftse100" || coin.symbol === "FTSE100";
      if (euFilter === "ftse250") return coin.indexCategory === "ftse250" || coin.symbol === "FTSE250";
      if (euFilter === "etf") return coin.indexCategory === "etf";
    }

    return true;
  });

  return (
    <div className={`bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative overflow-hidden transition-all duration-300 ${isGpw ? "shadow-emerald-950/10 hover:shadow-emerald-950/20" : "shadow-indigo-950/10 hover:shadow-indigo-950/20"}`}>
      <div className={`absolute top-0 left-0 w-1 h-full ${borderBg}`}></div>
      
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <div className="flex gap-2 p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-2xs font-mono mb-2 w-max">
            <button
              onClick={() => setActiveAssetTab("crypto")}
              className={`px-3 py-1.5 rounded-md transition font-medium cursor-pointer ${
                activeAssetTab === "crypto" ? "bg-slate-800 text-cyan-400 font-bold" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              🪙 Kryptowaluty
            </button>
            <button
              onClick={() => setActiveAssetTab("gpw")}
              className={`px-3 py-1.5 rounded-md transition font-medium cursor-pointer ${
                activeAssetTab === "gpw" ? "bg-slate-800 text-emerald-400 font-bold" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              🇵🇱 GPW (Warszawa)
            </button>
            <button
              onClick={() => setActiveAssetTab("eu")}
              className={`px-3 py-1.5 rounded-md transition font-medium cursor-pointer ${
                activeAssetTab === "eu" ? "bg-slate-800 text-cyan-400 font-bold" : "text-slate-500 hover:text-slate-300"
              }`}
            >
              🇪🇺 Europa (DAX / FTSE)
            </button>
          </div>
          <h2 className="text-sm font-sans font-semibold text-slate-400">
            {isGpw
              ? "Notowania GPW z opóźnieniem Yahoo Finance"
              : isEu
                ? "Giełdy europejskie (Xetra / LSE) z Yahoo Finance"
                : "Notowania w czasie rzeczywistym z Binance"}
          </h2>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {isEquity && (
            <button
              type="button"
              onClick={() => setShowIndexGuide(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-cyan-950/40 hover:bg-cyan-900/50 active:scale-95 text-cyan-300 rounded-lg text-xs transition duration-200 border border-cyan-800/60 cursor-pointer"
              title="Edukacyjny przewodnik po indeksach polskich i europejskich"
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Opis indeksów (PL &amp; EU)</span>
            </button>
          )}
          <button
            onClick={onRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 active:scale-95 text-slate-200 rounded-lg text-xs transition duration-200 border border-slate-700 disabled:opacity-50 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isRefreshing ? "animate-spin" : ""}`} />
            Odśwież ceny
          </button>
        </div>
      </div>

      {/* Search & Index Filters Row */}
      <div className="flex flex-col md:flex-row gap-3 mb-5 items-center justify-between pb-3 border-b border-slate-850/60">
        {/* Search Input */}
        <div className="relative w-full md:w-64">
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj po nazwie / symbolu..."
            className="w-full bg-slate-950 border border-slate-800 focus:border-cyan-500 focus:outline-none rounded-lg py-1.5 px-3 text-xs text-slate-100 transition"
          />
        </div>

        {/* Index filter tabs (only when GPW is active) */}
        {isGpw && (
          <div className="flex flex-wrap gap-1 p-0.5 bg-slate-950 border border-slate-850 rounded-lg text-2xs font-mono w-full md:w-auto">
            {([
              { id: "all", label: "Wszystkie" },
              { id: "index", label: "Indeksy" },
              { id: "wig20", label: "WIG20" },
              { id: "mwig40", label: "mWIG40" },
              { id: "swig80", label: "sWIG80" },
              { id: "ncindex", label: "NewConnect" },
            ] as const).map((filter) => (
              <button
                key={filter.id}
                onClick={() => setGpwFilter(filter.id)}
                className={`px-2.5 py-1.5 rounded-md transition font-medium cursor-pointer ${
                  gpwFilter === filter.id ? "bg-slate-800 text-emerald-400 font-bold" : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        )}
        {/* Index filter tabs (EU) */}
        {isEu && (
          <div className="flex flex-wrap gap-1 p-0.5 bg-slate-950 border border-slate-850 rounded-lg text-2xs font-mono w-full md:w-auto">
            {([
              { id: "all", label: "Wszystkie" },
              { id: "index", label: "Indeksy" },
              { id: "dax", label: "🇩🇪 DAX" },
              { id: "mdax", label: "🇩🇪 MDAX" },
              { id: "ftse100", label: "🇬🇧 FTSE 100" },
              { id: "ftse250", label: "🇬🇧 FTSE 250" },
              { id: "etf", label: "ETF" },
            ] as const).map((filter) => (
              <button
                key={filter.id}
                onClick={() => setEuFilter(filter.id)}
                className={`px-2.5 py-1.5 rounded-md transition font-medium cursor-pointer ${
                  euFilter === filter.id ? "bg-slate-800 text-cyan-400 font-bold" : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {filter.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-slate-800 text-xs font-mono text-slate-400 uppercase tracking-wider">
              <th className="py-3 px-2">{isEquity ? "Instrument" : "Waluta"}</th>
              <th className="py-3 px-2 text-right">Cena ({isGpw ? "PLN" : isEu ? "EUR/GBP" : "USD"})</th>
              <th className="py-3 px-2 text-right">Zmień 24h</th>
              <th className="py-3 px-4 text-center">Trend (Sparkline)</th>
              <th className="py-3 px-2 text-right">Min/Max 24h</th>
              <th className="py-3 px-2 text-right">Akcje</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/50">
            {filteredCoins.map((coin) => {
              const isPositive = coin.change24h >= 0;
              const isSelected = selectedSymbol === coin.symbol;
              const { prefix: currencyPref, suffix: currencySuff, code: currencyCode } = getAssetCurrencyFormat(coin, activeAssetTab);

              return (
                <tr
                  key={coin.id}
                  onClick={() => {
                    if (isGpw && coin.indexCategory === "index") {
                      const symbolLower = coin.symbol.toLowerCase();
                      if (symbolLower.includes("wig20")) setGpwFilter("wig20");
                      else if (symbolLower.includes("mwig40")) setGpwFilter("mwig40");
                      else if (symbolLower.includes("swig80")) setGpwFilter("swig80");
                      else if (symbolLower.includes("ncindex")) setGpwFilter("ncindex");
                      else if (symbolLower === "wig") setGpwFilter("all");
                    } else if (isEu && coin.indexCategory === "index") {
                      const symbolLower = coin.symbol.toLowerCase();
                      if (symbolLower === "dax") setEuFilter("dax");
                      else if (symbolLower === "mdax") setEuFilter("mdax");
                      else if (symbolLower === "ftse100") setEuFilter("ftse100");
                      else if (symbolLower === "ftse250") setEuFilter("ftse250");
                      else setEuFilter("all");
                    }
                    onSelectCoin(coin);
                  }}
                  className={`group hover:bg-slate-800/40 transition duration-150 cursor-pointer ${
                    isSelected ? borderSelectedLeft : ""
                  }`}
                >
                  <td className="py-4 px-2">
                    <div className="flex items-center gap-3">
                      <AssetIcon
                        symbol={coin.symbol}
                        name={coin.name}
                        isIndex={coin.indexCategory === "index"}
                        isSelected={isSelected}
                        isGpw={isEquity}
                      />
                      <div>
                        <div className="font-sans font-medium text-slate-200 text-sm group-hover:text-cyan-400 transition-colors flex items-center gap-1.5">
                          {coin.name}
                          {coin.isSimulated && (
                            <span
                              className="text-[8px] px-1 py-0.5 rounded bg-amber-950/60 text-amber-400 border border-amber-800/50 font-mono uppercase"
                              title="Brak notowań Yahoo — cena zastępcza"
                            >
                              sym.
                            </span>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 uppercase font-mono">
                          {coin.symbol}/{coin.symbol === "CRYPTO-INDEX" ? "PKT" : isEquity ? currencyCode : "USDT"}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="py-4 px-2 text-right font-mono font-semibold text-slate-100 text-sm">
                    {currencyPref}{coin.price.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 4 })}{currencySuff}
                  </td>

                  <td className={`py-4 px-2 text-right font-mono text-sm`}>
                    <div className={`inline-flex items-center gap-1 font-medium ${isPositive ? "text-emerald-400" : "text-rose-400"}`}>
                      {isPositive ? <TrendingUp className="w-3.5 h-3.5" /> : <TrendingDown className="w-3.5 h-3.5" />}
                      <span>{isPositive ? "+" : ""}{coin.change24h.toFixed(2)}%</span>
                    </div>
                  </td>

                  <td className="py-4 px-4 flex justify-center">
                    {renderSparkline(coin.sparkline, isPositive)}
                  </td>

                  <td className="py-4 px-2 text-right font-mono text-xs text-slate-400">
                    <div className="text-slate-300">{currencyPref}{coin.high24h.toLocaleString(undefined, { maximumFractionDigits: 2 })}{currencySuff}</div>
                    <div className="text-slate-500">{currencyPref}{coin.low24h.toLocaleString(undefined, { maximumFractionDigits: 2 })}{currencySuff}</div>
                  </td>

                  <td className="py-4 px-2 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end gap-2">
                      {onQuickBuy && (
                        <button
                          onClick={() => onQuickBuy(coin.symbol, coin.price)}
                          title="Dodaj transakcję (Kup)"
                          className={`p-1.5 bg-emerald-950/40 hover:bg-emerald-900/60 border border-emerald-800/50 text-emerald-400 hover:text-emerald-300 rounded-lg active:scale-90 transition duration-150 flex items-center gap-1 text-xs px-2.5 font-medium`}
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Kup</span>
                        </button>
                      )}
                      <button
                        onClick={() => onQuickAlert(coin.symbol, coin.price)}
                        title="Ustaw alert cenowy"
                        className={`p-1.5 bg-slate-800 ${hoverBtnColorAlert} border border-slate-700 text-slate-300 hover:text-white rounded-lg active:scale-90 transition duration-150`}
                      >
                        <Bell className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => onSelectCoin(coin)}
                        title="Analiza techniczna AI"
                        className={`p-1.5 bg-slate-800 ${hoverBtnColorAnal} border border-slate-700 text-slate-300 hover:text-white rounded-lg active:scale-90 transition duration-150 flex items-center gap-1 text-xs px-2.5 font-medium`}
                      >
                        <Zap className="w-3.5 h-3.5" />
                        <span>Analizuj</span>
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <IndexGuideModal
        isOpen={showIndexGuide}
        onClose={() => setShowIndexGuide(false)}
        initialRegionFilter={isGpw ? "PL" : isEu ? "EU" : "ALL"}
      />
    </div>
  );
};

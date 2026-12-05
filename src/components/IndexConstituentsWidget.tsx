import React, { useState } from "react";
import { CryptoData } from "../types";
import { TrendingUp, TrendingDown, Zap, Search, LayoutGrid, BookOpen, ChevronDown, ChevronUp, Info } from "lucide-react";
import { AssetIcon } from "./AssetIcon";
import { getAssetCurrencyFormat } from "../utils/assetFormat";
import { getIndexDescription } from "../utils/indexDescriptions";

interface IndexConstituentsWidgetProps {
  selectedIndex: CryptoData;
  gpwAssets: CryptoData[];
  onSelectCoin: (coin: CryptoData) => void;
  selectedSymbol?: string;
}

export const IndexConstituentsWidget: React.FC<IndexConstituentsWidgetProps> = ({
  selectedIndex,
  gpwAssets,
  onSelectCoin,
  selectedSymbol,
}) => {
  const [searchQuery, setSearchQuery] = useState("");
  const [showInfo, setShowInfo] = useState(true);

  const category = selectedIndex.symbol.toLowerCase();
  const indexDesc = getIndexDescription(selectedIndex.symbol);
  
  // Filter companies that belong to the current index
  const CRYPTO_BASKET_SYMBOLS = new Set(["BTC", "ETH", "SOL", "ADA", "DOT", "UNI", "AAVE", "MKR", "LDO", "DOGE"]);
  const constituents = gpwAssets.filter((coin) => {
    // Exclude indices themselves
    if (coin.indexCategory === "index") return false;

    if (category === "crypto-index") {
      return CRYPTO_BASKET_SYMBOLS.has(coin.symbol.toUpperCase());
    }
    
    // WIG contains all GPW companies; EUROSTOXX50 shows all EU companies
    if (category === "wig" || category === "eurostoxx50") return true;
    
    // Otherwise match category (e.g. "wig20" === "wig20", "dax" === "dax", "ftse100" === "ftse100")
    return coin.indexCategory === category;
  });

  // Apply search query filter
  const filteredConstituents = constituents.filter((coin) => {
    const q = searchQuery.toLowerCase();
    return (
      coin.symbol.toLowerCase().includes(q) ||
      coin.name.toLowerCase().includes(q)
    );
  });

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative overflow-hidden">
      <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500"></div>
      
      {/* Header section */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 mb-5 pb-4 border-b border-slate-850/60">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-emerald-500/10 text-emerald-400 rounded-xl border border-emerald-500/20">
            <LayoutGrid className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-md font-sans font-semibold text-slate-100 flex items-center gap-2">
              Składniki indeksu {selectedIndex.name}
              <span className="text-2xs font-mono px-2 py-0.5 bg-emerald-950 text-emerald-400 border border-emerald-800/40 rounded-full font-bold">
                {constituents.length} spółek
              </span>
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Kliknij dowolną spółkę poniżej, aby załadować jej wykres oraz analizę techniczną AI
            </p>
          </div>
        </div>

        {/* Local Search Input */}
        <div className="relative w-full md:w-64">
          <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none text-slate-500">
            <Search className="w-3.5 h-3.5" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Szukaj spółki w indeksie..."
            className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 focus:outline-none rounded-lg py-1.5 pl-9 pr-3 text-xs text-slate-100 transition"
          />
        </div>
      </div>

      {/* Educational Index Description Card */}
      {indexDesc && (
        <div className="mb-5 bg-slate-950/70 border border-slate-800 rounded-xl overflow-hidden">
          <button
            type="button"
            onClick={() => setShowInfo((prev) => !prev)}
            className="w-full px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-900/60 transition cursor-pointer"
          >
            <div className="flex items-center gap-2 flex-wrap">
              <BookOpen className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-xs font-semibold text-slate-100">
                Informacje o indeksie: {indexDesc.name}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                {indexDesc.region}
              </span>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-indigo-950/60 border border-indigo-800/40 text-indigo-300">
                {indexDesc.indexType}
              </span>
            </div>
            {showInfo ? (
              <ChevronUp className="w-4 h-4 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-slate-400 shrink-0" />
            )}
          </button>

          {showInfo && (
            <div className="px-4 pb-4 pt-2 border-t border-slate-800/70 space-y-2.5 text-xs">
              <p className="text-slate-200 leading-relaxed">{indexDesc.summary}</p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                <div className="bg-slate-900/70 border border-slate-800/70 rounded-lg p-2.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold block mb-0.5">
                    Metodologia i skład
                  </span>
                  <span className="text-slate-300 leading-relaxed">{indexDesc.methodology}</span>
                </div>
                <div className="bg-slate-900/70 border border-slate-800/70 rounded-lg p-2.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold block mb-0.5">
                    Kluczowe sektory
                  </span>
                  <span className="text-slate-300 leading-relaxed">{indexDesc.keySectors}</span>
                </div>
              </div>
              <div className="flex items-start gap-2 bg-cyan-950/20 border border-cyan-800/30 rounded-lg p-2.5 text-slate-300">
                <Info className="w-3.5 h-3.5 text-cyan-400 shrink-0 mt-0.5" />
                <span>
                  <strong className="text-cyan-300">Wskazówka edukacyjna:</strong> {indexDesc.investorNote}
                </span>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Grid of companies */}
      {filteredConstituents.length > 0 ? (
        <div className="max-h-[300px] overflow-y-auto pr-1 space-y-3 custom-scrollbar">
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
            {filteredConstituents.map((coin) => {
              const isPositive = coin.change24h >= 0;
              const isSelected = selectedSymbol === coin.symbol;
              return (
                <div
                  key={coin.id}
                  onClick={() => onSelectCoin(coin)}
                  className={`bg-slate-950/60 border rounded-xl p-3.5 hover:bg-slate-900/60 transition duration-200 cursor-pointer group flex flex-col justify-between gap-2 relative shadow-inner ${
                    isSelected
                      ? "border-emerald-500 bg-emerald-950/20 shadow-[0_0_12px_rgba(16,185,129,0.15)] ring-1 ring-emerald-500/30"
                      : "border-slate-850 hover:border-emerald-500/50"
                  }`}
                >
                  <div className="flex justify-between items-start">
                    <AssetIcon symbol={coin.symbol} name={coin.name} size="sm" isSelected={isSelected} isGpw={coin.assetType !== "crypto"} />
                    <span className="text-xs font-mono font-semibold text-slate-100">
                      {(() => {
                        const fmt = getAssetCurrencyFormat(coin, coin.assetType || "gpw");
                        return `${fmt.prefix}${coin.price.toLocaleString(undefined, {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}${fmt.suffix}`;
                      })()}
                    </span>
                  </div>

                  <div className="font-sans font-medium text-slate-350 text-xs truncate w-full group-hover:text-cyan-400 transition-colors">
                    {coin.name}
                  </div>

                  <div className="flex justify-between items-center border-t border-slate-900/60 pt-2 mt-1">
                    <span
                      className={`inline-flex items-center gap-0.5 text-2xs font-mono font-semibold ${
                        isPositive ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {isPositive ? (
                        <TrendingUp className="w-3 h-3" />
                      ) : (
                        <TrendingDown className="w-3 h-3" />
                      )}
                      {isPositive ? "+" : ""}
                      {coin.change24h.toFixed(2)}%
                    </span>
                    <Zap className="w-3.5 h-3.5 text-slate-600 group-hover:text-emerald-400 group-hover:scale-110 transition duration-150" />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="text-center py-8 bg-slate-950/40 border border-dashed border-slate-800 rounded-xl">
          <p className="text-xs text-slate-500 font-mono">
            {searchQuery
              ? "Brak spółek spełniających kryteria wyszukiwania."
              : "Brak przypisanych spółek w tym indeksie."}
          </p>
        </div>
      )}
    </div>
  );
};

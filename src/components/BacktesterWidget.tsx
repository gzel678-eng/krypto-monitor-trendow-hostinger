import React, { useState, useEffect } from "react";
import { CryptoData } from "../types";
import { Play, TrendingUp, TrendingDown, Clock, AlertTriangle, CheckCircle, RefreshCw } from "lucide-react";
import { getAssetCurrencyFormat } from "../utils/assetFormat";

interface BacktestTrigger {
  date: string;
  triggerPrice: number;
  indicatorValue: number;
  lookahead1: { price: number; change: number } | null;
  lookahead5: { price: number; change: number } | null;
  lookahead10: { price: number; change: number } | null;
}

interface BacktestStats {
  totalTriggers: number;
  avgChange1: number;
  winRate1: number;
  avgChange5: number;
  winRate5: number;
  avgChange10: number;
  winRate10: number;
}

interface BacktesterWidgetProps {
  selectedCoin: CryptoData | null;
}

const BacktesterWidgetComponent: React.FC<BacktesterWidgetProps> = ({ selectedCoin }) => {
  const [alertType, setAlertType] = useState<"PRICE" | "RSI" | "EMA">("RSI");
  const [condition, setCondition] = useState<"ABOVE" | "BELOW">("BELOW");
  const [targetPrice, setTargetPrice] = useState<string>("30");
  const [interval, setInterval] = useState<string>("24H");
  const [indicatorPeriod, setIndicatorPeriod] = useState<string>("14");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");
  const [stats, setStats] = useState<BacktestStats | null>(null);
  const [triggers, setTriggers] = useState<BacktestTrigger[]>([]);

  // Automatically adjust defaults based on alert type
  useEffect(() => {
    if (alertType === "RSI") {
      setTargetPrice(condition === "BELOW" ? "30" : "70");
      setIndicatorPeriod("14");
    } else if (alertType === "EMA") {
      setTargetPrice("0"); // targetPrice is not directly input for EMA (EMA uses crossovers)
      setIndicatorPeriod("200");
    } else {
      setTargetPrice(selectedCoin ? Math.round(selectedCoin.price * 0.95).toString() : "100");
    }
  }, [alertType, condition, selectedCoin?.symbol]);

  const handleRunBacktest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCoin) return;

    setLoading(true);
    setError("");
    setStats(null);
    setTriggers([]);

    try {
      const response = await fetch("/api/backtest", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          symbol: selectedCoin.symbol,
          assetType: selectedCoin.assetType || "crypto",
          alertType,
          condition,
          targetPrice: Number(targetPrice),
          interval,
          indicatorPeriod: Number(indicatorPeriod),
        }),
      });

      const data = await response.json();
      if (data.success) {
        setStats(data.statistics);
        setTriggers(data.triggers);
      } else {
        setError(data.error || "Wystąpił błąd podczas symulacji backtestu.");
      }
    } catch (err) {
      setError("Nie udało się połączyć z serwerem.");
    } finally {
      setLoading(false);
    }
  };

  const fmt = selectedCoin ? getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto") : { prefix: "$", suffix: "", code: "USD" };
  const currencySign = fmt.suffix || ` ${fmt.prefix || "$"}`;

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative">
      <div className="absolute top-0 left-0 w-1 h-full bg-emerald-500"></div>

      <div className="flex justify-between items-center mb-4">
        <div>
          <h3 className="text-md font-sans font-semibold text-slate-100 flex items-center gap-2">
            🧪 Piaskownica Inwestora: Backtester AI
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Przetestuj skuteczność sygnałów dla <strong className="text-emerald-400">{selectedCoin?.symbol || "aktywa"}</strong> na historycznych świecach rynkowych.
          </p>
        </div>
      </div>

      <form onSubmit={handleRunBacktest} className="grid grid-cols-1 md:grid-cols-6 gap-3 mb-6 bg-slate-950/60 p-4 rounded-lg border border-slate-850">
        <div className="md:col-span-1">
          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Wskaźnik</label>
          <select
            value={alertType}
            onChange={(e) => setAlertType(e.target.value as any)}
            className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 text-xs font-mono text-white"
          >
            <option value="PRICE">Cena</option>
            <option value="RSI">RSI</option>
            <option value="EMA">EMA</option>
          </select>
        </div>

        <div className="md:col-span-1">
          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Warunek</label>
          <select
            value={condition}
            onChange={(e) => setCondition(e.target.value as any)}
            className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 text-xs font-mono text-white"
          >
            <option value="ABOVE">{alertType === "EMA" ? "Cena > EMA" : "Przekroczy >"}</option>
            <option value="BELOW">{alertType === "EMA" ? "Cena < EMA" : "Spadnie poniżej <"}</option>
          </select>
        </div>

        {alertType !== "EMA" && (
          <div className="md:col-span-1">
            <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Próg aktywacji</label>
            <input
              type="number"
              step="any"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 text-xs font-mono text-white"
              required
            />
          </div>
        )}

        <div className="md:col-span-1">
          <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Interwał świec</label>
          <select
            value={interval}
            onChange={(e) => setInterval(e.target.value)}
            className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 text-xs font-mono text-white"
          >
            <option value="1H">1 Godzina</option>
            <option value="24H">1 Dzień (24H)</option>
            <option value="7D">Tygodniowy</option>
            <option value="30D">Miesięczny</option>
          </select>
        </div>

        {alertType !== "PRICE" && (
          <div className="md:col-span-1">
            <label className="text-2xs text-slate-500 font-mono uppercase block mb-1">Okres wskaźnika</label>
            <input
              type="number"
              value={indicatorPeriod}
              onChange={(e) => setIndicatorPeriod(e.target.value)}
              className="w-full bg-slate-900 border border-slate-800 rounded px-2.5 py-1.5 focus:outline-none focus:border-emerald-500 text-xs font-mono text-white"
              min="2"
              max="500"
              required
            />
          </div>
        )}

        <div className={`md:col-span-1 flex items-end ${alertType === "EMA" ? "md:col-span-2" : ""} ${alertType === "PRICE" ? "md:col-span-2" : ""}`}>
          <button
            type="submit"
            disabled={loading || !selectedCoin}
            className="w-full py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded transition flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {loading ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Play className="w-3.5 h-3.5 fill-current" />
            )}
            Uruchom Symulację
          </button>
        </div>
      </form>

      {error && (
        <div className="p-3.5 bg-rose-950/40 border border-rose-800/50 rounded-lg text-xs text-rose-350 flex items-start gap-2 mb-4 animate-fade-in">
          <AlertTriangle className="w-4 h-4 shrink-0 text-rose-450" />
          {error}
        </div>
      )}

      {loading && (
        <div className="py-12 flex flex-col items-center justify-center text-slate-500 text-xs font-mono gap-2.5">
          <RefreshCw className="w-7 h-7 animate-spin text-emerald-400" />
          Trwa przetwarzanie historycznych świec i kalkulacja wskaźników...
        </div>
      )}

      {!loading && stats && (
        <div className="space-y-6 animate-fade-in">
          {/* Stats Cards Row */}
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1">
              📊 Wyniki Statystyczne Symulacji (Liczba wyzwoleń: {stats.totalTriggers})
            </h4>

            {stats.totalTriggers === 0 ? (
              <div className="p-4 bg-slate-950/40 border border-slate-800 rounded-lg text-xs text-slate-400 text-center font-mono">
                Brak historycznych dopasowań tego warunku w wybranym horyzoncie czasowym (250 świec). Spróbuj dostosować próg lub zmienić interwał.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                {/* Lookahead 1 */}
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-500 font-mono block uppercase">Po 1 Świecy</span>
                    <div className={`text-xl font-mono font-bold mt-1 ${stats.avgChange1 >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {stats.avgChange1 >= 0 ? "+" : ""}{stats.avgChange1.toFixed(2)}%
                    </div>
                  </div>
                  <div className="mt-2.5 border-t border-slate-900 pt-2 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Skuteczność (Win Rate)</span>
                    <span className={`font-mono font-bold ${stats.winRate1 >= 50 ? "text-emerald-400" : "text-amber-400"}`}>
                      {stats.winRate1}%
                    </span>
                  </div>
                </div>

                {/* Lookahead 5 */}
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-500 font-mono block uppercase">Po 5 Świecach</span>
                    <div className={`text-xl font-mono font-bold mt-1 ${stats.avgChange5 >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {stats.avgChange5 >= 0 ? "+" : ""}{stats.avgChange5.toFixed(2)}%
                    </div>
                  </div>
                  <div className="mt-2.5 border-t border-slate-900 pt-2 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Skuteczność (Win Rate)</span>
                    <span className={`font-mono font-bold ${stats.winRate5 >= 50 ? "text-emerald-400" : "text-amber-400"}`}>
                      {stats.winRate5}%
                    </span>
                  </div>
                </div>

                {/* Lookahead 10 */}
                <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col justify-between">
                  <div>
                    <span className="text-[10px] text-slate-500 font-mono block uppercase">Po 10 Świecach</span>
                    <div className={`text-xl font-mono font-bold mt-1 ${stats.avgChange10 >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                      {stats.avgChange10 >= 0 ? "+" : ""}{stats.avgChange10.toFixed(2)}%
                    </div>
                  </div>
                  <div className="mt-2.5 border-t border-slate-900 pt-2 flex justify-between items-center text-xs">
                    <span className="text-slate-400">Skuteczność (Win Rate)</span>
                    <span className={`font-mono font-bold ${stats.winRate10 >= 50 ? "text-emerald-400" : "text-amber-400"}`}>
                      {stats.winRate10}%
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Trigger List */}
          {triggers.length > 0 && (
            <div>
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                Historia niedawnych wyzwoleń (Ostatnie 5 sygnałów)
              </h4>

              <div className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950/40">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead>
                    <tr className="bg-slate-950 border-b border-slate-800 text-slate-400">
                      <th className="p-3">Data sygnału</th>
                      <th className="p-3 text-right">Cena wejścia</th>
                      <th className="p-3 text-right">{alertType === "PRICE" ? "Cena" : alertType}</th>
                      <th className="p-3 text-right">Cena po 10 świecach</th>
                      <th className="p-3 text-right">Wynik (10s)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-850/60">
                    {triggers.slice(0, 5).map((trig, idx) => {
                      const returnVal = trig.lookahead10 ? trig.lookahead10.change : null;
                      const outcomeOk = condition === "ABOVE"
                        ? (returnVal !== null && returnVal > 0)
                        : (returnVal !== null && returnVal < 0);

                      return (
                        <tr key={idx} className="hover:bg-slate-900/35 transition">
                          <td className="p-3 text-slate-350">{trig.date}</td>
                          <td className="p-3 text-right text-slate-200">{trig.triggerPrice.toLocaleString()}{currencySign}</td>
                          <td className="p-3 text-right text-slate-400">{trig.indicatorValue}</td>
                          <td className="p-3 text-right text-slate-300">
                            {trig.lookahead10 ? `${trig.lookahead10.price.toLocaleString()}${currencySign}` : "N/A"}
                          </td>
                          <td className="p-3 text-right">
                            {returnVal !== null ? (
                              <span className={`inline-flex items-center gap-1 font-bold ${returnVal >= 0 ? "text-emerald-400" : "text-rose-450"}`}>
                                {outcomeOk ? (
                                  <CheckCircle className="w-3 h-3 text-emerald-400" />
                                ) : (
                                  <AlertTriangle className="w-3 h-3 text-rose-450" />
                                )}
                                {returnVal >= 0 ? "+" : ""}{returnVal}%
                              </span>
                            ) : (
                              <span className="text-slate-500">Aktywne...</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {!loading && !stats && (
        <div className="py-8 text-center text-xs text-slate-500 font-mono leading-relaxed">
          Skonfiguruj parametry powyżej i kliknij <strong className="text-emerald-500">„Uruchom Symulację”</strong>,<br />
          aby zobaczyć analizę rentowności sygnału technicznego w ujęciu historycznym.
        </div>
      )}
    </div>
  );
};

export const BacktesterWidget = React.memo(
  BacktesterWidgetComponent,
  (prevProps, nextProps) =>
    prevProps.selectedCoin?.symbol === nextProps.selectedCoin?.symbol &&
    prevProps.selectedCoin?.assetType === nextProps.selectedCoin?.assetType
);

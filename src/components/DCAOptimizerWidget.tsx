import React, { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { CryptoData } from "../types";
import { Sliders, Sparkles, TrendingUp, Info, Maximize2, Minimize2 } from "lucide-react";
import { simulateDca } from "../utils/dcaSimulation";
import { getAssetCurrencyFormat } from "../utils/assetFormat";

interface DCAOptimizerProps {
  selectedCoin: CryptoData | null;
  historicalPrices: number[];
  activeInterval?: string;
}

const defaultSettings = {
  baseAmount: 500,
  rsiOversold: 35,
  rsiPanic: 25,
  rsiOverbought: 65,
  rsiFomo: 75,
  emaOffsetPct: 15,
  freqOption: "moderate",
};

function loadSettings() {
  try {
    const saved = JSON.parse(localStorage.getItem("dcaOptimizerSettings") || "null");
    if (!saved || typeof saved !== "object") return defaultSettings;
    const settings = { ...defaultSettings };
    for (const key of ["baseAmount", "rsiOversold", "rsiPanic", "rsiOverbought", "rsiFomo", "emaOffsetPct"] as const) {
      if (typeof saved[key] === "number" && Number.isFinite(saved[key])) settings[key] = saved[key];
    }
    if (["very_often", "often", "moderate", "rare", "time_daily", "time_weekly"].includes(saved.freqOption)) {
      settings.freqOption = saved.freqOption;
    }
    return settings;
  } catch {
    return defaultSettings;
  }
}

export const DCAOptimizerWidget: React.FC<DCAOptimizerProps> = ({
  selectedCoin,
  historicalPrices,
  activeInterval = "24H",
}) => {
  const [settings, setSettings] = useState(loadSettings);
  const { baseAmount, rsiOversold, rsiPanic, rsiOverbought, rsiFomo, emaOffsetPct, freqOption } = settings;
  const [isExpanded, setIsExpanded] = useState(false);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const wasExpandedRef = useRef(false);

  useEffect(() => {
    if (!isExpanded) {
      if (wasExpandedRef.current) expandButtonRef.current?.focus();
      wasExpandedRef.current = false;
      return;
    }
    wasExpandedRef.current = true;
    expandButtonRef.current?.focus();
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsExpanded(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [isExpanded]);
  
  useEffect(() => {
    localStorage.setItem("dcaOptimizerSettings", JSON.stringify(settings));
  }, [settings]);

  const fmt = selectedCoin ? getAssetCurrencyFormat(selectedCoin, selectedCoin.assetType || "crypto") : { prefix: "$", suffix: "", code: "USD" };
  const currencySym = fmt.suffix.trim() || fmt.prefix || "$";

  // Translate time-based selection to candle index offset based on activeInterval
  const frequency = useMemo(() => {
    // defaults:
    // 'very_often' => Co świecę (1)
    // 'often' => Co 5 świec
    // 'moderate' => Co 10 świec
    // 'rare' => Co 20 świec
    // 'time_daily' => Codziennie
    // 'time_weekly' => Co tydzień
    
    if (freqOption === "very_often") return 1;
    if (freqOption === "often") return 5;
    if (freqOption === "moderate") return 10;
    if (freqOption === "rare") return 20;

    const intervalUpper = activeInterval.toUpperCase();
    if (freqOption === "time_daily") {
      if (intervalUpper === "1H") return 288; // 5 min * 288 = 24h
      if (intervalUpper === "4H") return 96;  // 15 min * 96 = 24h
      if (intervalUpper === "24H") return 24; // 1 hour * 24 = 24h
      return 1;
    }
    if (freqOption === "time_weekly") {
      if (intervalUpper === "1H") return 288 * 7;
      if (intervalUpper === "4H") return 96 * 7;
      if (intervalUpper === "24H") return 24 * 7;
      if (intervalUpper === "7D") return 42; // 4 hour * 42 = 7 days
      return 7;
    }

    return 10;
  }, [freqOption, activeInterval]);

  const dcaResults = useMemo(() => simulateDca(historicalPrices, { baseAmount, frequency, rsiOversold, rsiPanic, rsiOverbought, rsiFomo, emaOffsetPct }), [historicalPrices, baseAmount, frequency, rsiOversold, rsiPanic, rsiOverbought, rsiFomo, emaOffsetPct]);

  // SVG Chart path calculation
  const svgPathData = useMemo(() => {
    if (!dcaResults || dcaResults.purchasePoints.length < 2) return null;
    const pts = dcaResults.purchasePoints;
    
    // Find limits
    const maxVal = Math.max(...pts.map(p => Math.max(p.stdCumValue, p.smartCumValue))) || 1;
    const minVal = 0;
    const len = pts.length;
    
    const width = 500;
    const height = 110;
    const padding = 10;
    
    const getX = (idx: number) => padding + (idx / (len - 1)) * (width - 2 * padding);
    const getY = (val: number) => height - padding - ((val - minVal) / (maxVal - minVal)) * (height - 2 * padding);
    
    let stdPath = "";
    let smartPath = "";
    
    pts.forEach((p, idx) => {
      const x = getX(idx);
      const yStd = getY(p.stdCumValue);
      const ySmart = getY(p.smartCumValue);
      
      if (idx === 0) {
        stdPath = `M ${x} ${yStd}`;
        smartPath = `M ${x} ${ySmart}`;
      } else {
        stdPath += ` L ${x} ${yStd}`;
        smartPath += ` L ${x} ${ySmart}`;
      }
    });
    
    return { stdPath, smartPath, maxVal };
  }, [dcaResults]);

  if (!selectedCoin || !dcaResults) {
    return (
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 text-center text-slate-500 italic text-2xs font-mono">
        Brak wystarczającej ilości danych historycznych do optymalizacji DCA.
      </div>
    );
  }

  const {
    stdInvested,
    stdValue,
    stdAvgPrice,
    stdProfit,
    stdProfitPct,
    smartInvested,
    smartCash,
    smartAssetValue,
    smartValue,
    smartAvgPrice,
    smartProfit,
    smartProfitPct,
    purchaseCount,
  } = dcaResults;

  const isSmartBetter = smartProfit > stdProfit;

  const content = (
    <div
      role={isExpanded ? "dialog" : undefined}
      aria-modal={isExpanded ? true : undefined}
      aria-label={isExpanded ? "Optymalizator DCA" : undefined}
      className={`bg-[#111A2E] border border-slate-700 rounded-xl p-4 sm:p-6 space-y-5 shadow-xl ${isExpanded
        ? "fixed inset-3 sm:inset-6 z-[101] max-w-6xl mx-auto overflow-y-auto"
        : "relative overflow-hidden"}`}
    >
      
      {/* HEADER SECTION */}
      <div className={`flex gap-3 ${isExpanded ? "items-start justify-between" : "flex-col items-start"}`}>
        <h3 className="text-sm font-bold text-slate-100 flex flex-wrap items-center gap-1.5 leading-snug min-w-0">
          <Sliders className="w-3.5 h-3.5 text-cyan-400" />
          Optymalizator DCA <span className="text-slate-400 font-normal">(AI / Wskaźnikowy)</span>
        </h3>
        <button
          ref={expandButtonRef}
          type="button"
          onClick={() => setIsExpanded(!isExpanded)}
          aria-label={isExpanded ? "Zamknij powiększony optymalizator DCA" : "Powiększ optymalizator DCA"}
          aria-expanded={isExpanded}
          className="shrink-0 inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs font-medium text-cyan-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-400 cursor-pointer"
        >
          {isExpanded ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          <span>{isExpanded ? "Zamknij" : "Powiększ"}</span>
        </button>
      </div>

      <span className="w-fit bg-cyan-950 text-cyan-400 text-xs font-mono px-2 py-0.5 rounded border border-cyan-800/40 font-bold uppercase tracking-wider flex items-center gap-1">
        <Sparkles className="w-3 h-3" /> Inteligentne DCA
      </span>

      <p className="text-xs text-slate-300 leading-relaxed font-sans">
        Porównaj standardowe zakupy z ulepszoną strategią <strong>Smart DCA</strong>. 
        Inteligentny asystent dynamicznie modyfikuje wolumen zakupów na podstawie poziomów RSI i chroni przed 
        kupowaniem na lokalnych szczytach powyżej średniej EMA 200.
      </p>
      <p className="text-xs text-slate-400 leading-relaxed">
        Obie strategie otrzymują tę samą kwotę w tych samych terminach. Smart DCA może zachować część wpłat w gotówce;
        wartość końcowa i wynik obejmują tę gotówkę. Symulacja nie uwzględnia opłat ani odsetek.
      </p>

      {/* Simulator Inputs & Custom sliders */}
      <div className={`grid grid-cols-1 gap-5 ${isExpanded ? "md:grid-cols-12" : ""}`}>
        
        {/* Left segment - inputs (5 cols) */}
        <div className={`${isExpanded ? "md:col-span-5" : ""} space-y-3.5 bg-slate-950/60 p-4 rounded-xl border border-slate-800`}>
          <span className="text-xs text-cyan-400 font-mono block uppercase font-bold tracking-wider">
            Konfiguracja Symulacji
          </span>

          <div>
            <label className="text-[11px] text-slate-500 font-mono block mb-1 uppercase">
              Kwota bazowa zakupów:
            </label>
            <div className="flex items-center gap-2">
              <input
                type="number"
                value={baseAmount}
                onChange={(e) => setSettings((previous) => ({ ...previous, baseAmount: Math.max(10, Number(e.target.value)) }))}
                className="bg-slate-900 border border-slate-800 rounded px-2.5 py-1 text-xs font-mono text-white w-full focus:outline-none focus:border-cyan-500"
              />
              <span className="text-slate-400 text-xs font-mono">{currencySym}</span>
            </div>
          </div>

          <div>
            <label className="text-[11px] text-slate-500 font-mono block mb-1 uppercase">
              Częstotliwość zakupów:
            </label>
            <select
              value={freqOption}
              onChange={(e) => setSettings((previous) => ({ ...previous, freqOption: e.target.value }))}
              className="bg-slate-900 border border-slate-800 rounded px-2 py-1 text-xs font-mono text-white w-full focus:outline-none focus:border-cyan-500"
            >
              <option value="very_often">Co świecę (Maksymalna)</option>
              <option value="often">Co 5 świec</option>
              <option value="moderate">Co 10 świec (Domyślna)</option>
              <option value="rare">Co 20 świec</option>
              <option value="time_daily">Codziennie (Automatycznie)</option>
              <option value="time_weekly">Co tydzień (Automatycznie)</option>
            </select>
          </div>

          <div className="border-t border-slate-900 pt-3 space-y-2.5">
            <span className="text-[11px] text-slate-400 font-mono block uppercase">
              Zaawansowane Progi Smart DCA:
            </span>

            {/* Slider 1: Oversold */}
            <div>
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mb-0.5">
                <span>RSI Wyprzedanie (1.5x zakup):</span>
                <span className="text-cyan-400 font-bold">{rsiOversold}</span>
              </div>
              <input
                type="range"
                min="30"
                max="50"
                value={rsiOversold}
                onChange={(e) => setSettings((previous) => ({ ...previous, rsiOversold: Number(e.target.value) }))}
                className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Slider 2: Panic */}
            <div>
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mb-0.5">
                <span>RSI Panika (2.0x zakup):</span>
                <span className="text-cyan-400 font-bold">{rsiPanic}</span>
              </div>
              <input
                type="range"
                min="15"
                max="30"
                value={rsiPanic}
                onChange={(e) => setSettings((previous) => ({ ...previous, rsiPanic: Number(e.target.value) }))}
                className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Slider 3: Overbought */}
            <div>
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mb-0.5">
                <span>RSI Wykupienie (0.5x zakup):</span>
                <span className="text-cyan-400 font-bold">{rsiOverbought}</span>
              </div>
              <input
                type="range"
                min="50"
                max="70"
                value={rsiOverbought}
                onChange={(e) => setSettings((previous) => ({ ...previous, rsiOverbought: Number(e.target.value) }))}
                className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Slider 4: FOMO */}
            <div>
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mb-0.5">
                <span>RSI FOMO (0.25x zakup):</span>
                <span className="text-cyan-400 font-bold">{rsiFomo}</span>
              </div>
              <input
                type="range"
                min="70"
                max="85"
                value={rsiFomo}
                onChange={(e) => setSettings((previous) => ({ ...previous, rsiFomo: Number(e.target.value) }))}
                className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>

            {/* Slider 5: EMA Max Offset */}
            <div>
              <div className="flex justify-between text-[11px] font-mono text-slate-400 mb-0.5">
                <span>Próg wstrzymania nad EMA 200:</span>
                <span className="text-cyan-400 font-bold">+{emaOffsetPct}%</span>
              </div>
              <input
                type="range"
                min="5"
                max="30"
                value={emaOffsetPct}
                onChange={(e) => setSettings((previous) => ({ ...previous, emaOffsetPct: Number(e.target.value) }))}
                className="w-full h-1 bg-slate-900 rounded-lg appearance-none cursor-pointer accent-cyan-500"
              />
            </div>
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-slate-800 pt-3 text-xs text-slate-400">
            <span>Ustawienia zapisują się lokalnie.</span>
            <button type="button" onClick={() => setSettings({ ...defaultSettings })} className="rounded border border-slate-700 px-2 py-1 text-slate-200 hover:bg-slate-800 cursor-pointer">
              Przywróć domyślne
            </button>
          </div>
        </div>

        {/* Right segment - charts & stats cards (7 cols) */}
        <div className={`${isExpanded ? "md:col-span-7" : ""} flex flex-col gap-4 min-w-0`}>
          
          {/* Stats Cards Row */}
          <div className={`grid grid-cols-1 gap-4 ${isExpanded ? "lg:grid-cols-2" : ""}`}>
            {/* Standard DCA Card */}
            <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col justify-between text-left">
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs text-slate-500 uppercase font-mono font-bold">Standardowe DCA</span>
                <span className="text-[11px] text-slate-400 font-mono bg-slate-900 px-1.5 py-0.5 rounded">Wpłat: {purchaseCount}</span>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Śr. cena:</span>
                  <span className="font-mono text-slate-200">{stdAvgPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Wpłacony kapitał:</span>
                  <span className="font-mono text-slate-200">{stdInvested.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Niewykorzystane:</span>
                  <span className="font-mono text-slate-200">0 {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Wartość końcowa:</span>
                  <span className="font-mono text-slate-100 font-bold">{stdValue.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-900 flex justify-between items-center">
                <span className="text-[11px] text-slate-500 uppercase font-mono">Wynik</span>
                <span className={`text-xs font-mono font-bold ${stdProfit >= 0 ? "text-emerald-400" : "text-rose-450"}`}>
                  {stdProfit >= 0 ? "+" : ""}{stdProfit.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym} ({stdProfitPct.toFixed(2)}%)
                </span>
              </div>
            </div>

            {/* Smart DCA Card */}
            <div className="bg-slate-950 p-4 rounded-xl border border-cyan-900/60 flex flex-col justify-between text-left relative overflow-hidden">
              {isSmartBetter && (
                <div className="absolute top-0 right-0 bg-cyan-600/25 border-l border-b border-cyan-500/30 text-cyan-400 text-xs font-mono font-bold px-2 py-0.5 rounded-bl uppercase tracking-wider">
                  Lepszy wynik
                </div>
              )}
              <div className="flex justify-between items-center mb-1.5">
                <span className="text-xs text-cyan-400 uppercase font-mono font-bold flex items-center gap-1">
                  <TrendingUp className="w-3 h-3" /> Smart DCA
                </span>
              </div>
              <div className="space-y-1 text-xs">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Śr. cena:</span>
                  <span className="font-mono text-cyan-400 font-bold">{smartAvgPrice.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Wpłacony kapitał:</span>
                  <span className="font-mono text-slate-200">{stdInvested.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Zakupy aktywa:</span>
                  <span className="font-mono text-slate-200">{smartInvested.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Niewykorzystane:</span>
                  <span className="font-mono text-slate-200">{smartCash.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Wartość aktywa:</span>
                  <span className="font-mono text-slate-200">{smartAssetValue.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-400">Łącznie z gotówką:</span>
                  <span className="font-mono text-slate-100 font-bold">{smartValue.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym}</span>
                </div>
              </div>
              <div className="mt-3 pt-2 border-t border-slate-900 flex justify-between items-center">
                <span className="text-[11px] text-slate-500 uppercase font-mono">Wynik</span>
                <span className={`text-xs font-mono font-bold ${smartProfit >= 0 ? "text-emerald-400" : "text-rose-450"}`}>
                  {smartProfit >= 0 ? "+" : ""}{smartProfit.toLocaleString(undefined, { maximumFractionDigits: 2 })} {currencySym} ({smartProfitPct.toFixed(2)}%)
                </span>
              </div>
            </div>
          </div>

          {/* SVG CHART SEGMENT */}
          {svgPathData && (
            <div className="bg-slate-950 p-3 rounded-xl border border-slate-850 text-left space-y-2">
              <span className="text-[11px] text-slate-400 font-mono block uppercase">
                Wartość portfela w czasie (Smart DCA obejmuje gotówkę)
              </span>

              <div className="relative">
                <svg viewBox="0 0 500 110" className="w-full h-24 overflow-visible">
                  {/* Grid Lines */}
                  <line x1="10" y1="10" x2="490" y2="10" stroke="#1e293b" strokeWidth="0.5" strokeDasharray="3" />
                  <line x1="10" y1="55" x2="490" y2="55" stroke="#1e293b" strokeWidth="0.5" strokeDasharray="3" />
                  <line x1="10" y1="100" x2="490" y2="100" stroke="#1e293b" strokeWidth="0.5" strokeDasharray="3" />

                  {/* Standard DCA line */}
                  <path
                    d={svgPathData.stdPath}
                    fill="none"
                    stroke="#94a3b8"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />

                  {/* Smart DCA line */}
                  <path
                    d={svgPathData.smartPath}
                    fill="none"
                    stroke="#06b6d4"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="drop-shadow-[0_0_4px_rgba(6,182,212,0.3)]"
                  />
                </svg>

                {/* Legends */}
                <div className="flex justify-between text-xs font-mono text-slate-500 px-1 pt-1">
                  <span>Start</span>
                  <span className="flex items-center gap-1.5">
                    <span className="w-1.5 h-1.5 rounded-full bg-slate-400"></span> Standard DCA
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-400 ml-2"></span> Smart DCA (Max: {Math.round(svgPathData.maxVal).toLocaleString()} {currencySym})
                  </span>
                  <span>Koniec</span>
                </div>
              </div>
            </div>
          )}

        </div>

      </div>

      {/* Info Notice details */}
      <div className="bg-slate-950/40 border border-slate-900 rounded p-2.5 flex items-start gap-2 text-[11px] text-slate-400 leading-relaxed font-mono text-left select-none">
        <Info className="w-3.5 h-3.5 text-cyan-500 shrink-0 mt-0.5" />
        <div>
          <strong className="text-slate-300 block mb-0.5">Zasady modyfikacji Smart DCA:</strong>
          - Kupuj 1.5x przy RSI &lt; {rsiOversold} i 2.0x przy RSI &lt; {rsiPanic} (Akumulacja w dołkach).<br />
          - Ogranicz do 0.5x przy RSI &gt; {rsiOverbought} i 0.25x przy RSI &gt; {rsiFomo} (Ograniczanie ryzyka FOMO).<br />
          - Wstrzymaj zakupy (0.0x), jeśli cena spot przewyższa średnią EMA 200 o ponad +{emaOffsetPct}% (Unikanie szczytów).
        </div>
      </div>
    </div>
  );

  return isExpanded
    ? createPortal(
        <>
          <div className="fixed inset-0 z-[100] bg-slate-950/85" onClick={() => setIsExpanded(false)} aria-hidden="true" />
          {content}
        </>,
        document.body,
      )
    : content;
};

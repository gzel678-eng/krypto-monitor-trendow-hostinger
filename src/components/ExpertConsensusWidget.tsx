import React, { useState, useEffect } from "react";
import { CryptoData, ExpertConsensus, ExpertOpinion } from "../types";
import { Play, Sparkles, AlertTriangle, CheckCircle, RefreshCw, Zap, Users, Info, ArrowUpRight, ArrowDownRight } from "lucide-react";
import { buildAiRequestHeaders } from "../utils/aiHeaders";

interface ExpertConsensusWidgetProps {
  selectedCoin: CryptoData | null;
}

function ExpertConsensusWidgetComponent({ selectedCoin }: ExpertConsensusWidgetProps) {
  const [consensus, setConsensus] = useState<ExpertConsensus | null>(null);
  const [loading, setLoading] = useState(false);
  const [aiAnalysis, setAiAnalysis] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<"experts" | "ai">("experts");

  const activeSymbol = selectedCoin?.symbol || "BTC";

  useEffect(() => {
    fetchConsensus();
    setAiAnalysis("");
    setActiveTab("experts");
  }, [activeSymbol]);

  const fetchConsensus = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/expert-consensus", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        body: JSON.stringify({ symbol: activeSymbol, assetType: selectedCoin?.assetType || "crypto" }),
      });
      const res = await response.json();
      if (res.success) {
        setConsensus(res.data);
      }
    } catch (err) {
      console.error("Failed to load expert recommendations", err);
    } finally {
      setLoading(false);
    }
  };

  const getAiConsensusReport = async () => {
    setAiLoading(true);
    setActiveTab("ai");
    try {
      const response = await fetch("/api/expert-consensus", {
        method: "POST",
        headers: buildAiRequestHeaders(),
        // Triggering the ai prompt because key is present (or gets mocked gracefully if offline)
        body: JSON.stringify({ symbol: activeSymbol, assetType: selectedCoin?.assetType || "crypto" }),
      });
      const res = await response.json();
      if (res.success) {
        setConsensus(res.data);
        setAiAnalysis(res.data.aiReasoning || "Brak uzasadnienia");
      }
    } catch (err) {
      console.error(err);
      setAiAnalysis("Nie udało się pobrać raportu konsensusu AI giełdy.");
    } finally {
      setAiLoading(false);
    }
  };

  if (!consensus) {
    return (
      <div className="bg-slate-900 border border-slate-800 p-6 rounded-xl flex items-center justify-center text-slate-500 font-mono text-xs gap-3">
        <RefreshCw className="w-4 h-4 animate-spin text-cyan-400" />
        <span>Pobieranie rekomendacji rynkowych...</span>
      </div>
    );
  }

  // Determine recommendation pill styling
  let recColorClass = "text-amber-400 bg-amber-950/40 border border-amber-800/60";
  let recLabel = "Wstrzymaj się / Trzymaj";
  let recDescription = "Analitycy sugerują obojętność lub ostrożną akumulację na obecnym poziomie cenowym.";

  if (consensus.recommendation === "KUPUJ") {
    recColorClass = "text-emerald-400 bg-emerald-950/45 border border-emerald-800/70 shadow-[0_0_15px_rgba(16,185,129,0.15)]";
    recLabel = "KUPUJ (Kombinacja Wskaźników)";
    recDescription = "Konsensus giełdowy wskazuje na zdecydowaną przewagę byków. Rekomendacja zakupowa.";
  } else if (consensus.recommendation === "SPRZEDAJ") {
    recColorClass = "text-rose-400 bg-rose-950/45 border border-rose-800/70 shadow-[0_0_15px_rgba(244,63,94,0.15)]";
    recLabel = "SPRZEDAJ (Ryzyko Korekty)";
    recDescription = "Sentyment wykazuje przegrzanie lub osłabienie wolumenu. Istnieje podwyższone ryzyko spadków.";
  }

  return (
    <div className="bg-slate-900 border border-slate-800 rounded-xl p-5 shadow-2xl relative overflow-hidden">
      
      {/* GLOWING AMBIENT CORNER */}
      <div className={`absolute -right-16 -top-16 w-32 h-32 rounded-full opacity-10 blur-2xl ${
        consensus.recommendation === "KUPUJ" ? "bg-emerald-500" : consensus.recommendation === "SPRZEDAJ" ? "bg-rose-500" : "bg-amber-400"
      }`}></div>

      {/* HEADER ROW */}
      <div className="flex flex-col sm:flex-row justify-between sm:items-center gap-3 pb-4 border-b border-slate-800 mb-4">
        <div>
          <h3 className="text-md font-sans font-semibold text-white flex items-center gap-2 flex-wrap">
            <Users className="w-5 h-5 text-cyan-400" />
            Rekomendacje Ekspertów Giełdowych: <span className="text-cyan-400 font-mono font-bold font-sans">{activeSymbol}</span>
            <span className="text-[9px] px-2 py-0.5 bg-indigo-950/60 text-indigo-300 border border-indigo-800/40 rounded font-mono uppercase tracking-wider">
              Konsensus
            </span>
          </h3>
          <p className="text-xs text-slate-400 mt-0.5">
            Zagregowany konsensus analityczny. Profilowane opinie stanowią syntezę AI na podstawie rzeczywistych wiadomości i analiz rynkowych.
          </p>
        </div>

        {/* Tab Selection */}
        <div className="flex h-8 p-0.5 bg-slate-950 border border-slate-800/80 rounded-lg text-2xs font-mono">
          <button
            onClick={() => setActiveTab("experts")}
            className={`px-3 py-1 rounded-md transition font-medium ${
              activeTab === "experts" ? "bg-slate-800 text-cyan-400" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            Opinie ({consensus.opinions.length})
          </button>
          <button
            onClick={() => {
              setActiveTab("ai");
              if (!aiAnalysis) getAiConsensusReport();
            }}
            className={`px-3 py-1 rounded-md transition font-medium flex items-center gap-1 ${
              activeTab === "ai" ? "bg-slate-800 text-[#6366f1]" : "text-slate-500 hover:text-slate-300"
            }`}
          >
            <Sparkles className="w-3 h-3 text-[#6366f1]" />
            Analiza AI
          </button>
        </div>
      </div>

      {/* METERS & RECOMMENDER STATUS BAR ROW */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5 mb-5 items-center">
        
        {/* SPEEDOMETER GAUGE - Left Segment (4 Columns) */}
        <div className="md:col-span-4 bg-slate-950/80 p-4 rounded-xl border border-slate-850 flex flex-col items-center justify-center text-center relative min-h-[145px]">
          <span className="text-[10px] text-slate-500 font-mono uppercase tracking-widest font-bold mb-3 block">
            INTENSYWNOŚĆ REKOMENDACJI
          </span>
          
          {/* Circular Gauge Representation */}
          <div className="relative w-24 h-24 flex items-center justify-center">
            
            {/* Simple Half Arc Ring */}
            <svg className="w-full h-full transform -rotate-90" viewBox="0 0 36 36">
              <path
                className="text-slate-800"
                strokeWidth="3"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
              <path
                className={
                  consensus.recommendation === "KUPUJ" 
                    ? "text-emerald-500" 
                    : consensus.recommendation === "SPRZEDAJ" 
                      ? "text-rose-500" 
                      : "text-amber-400"
                }
                strokeDasharray={`${consensus.score}, 100`}
                strokeWidth="3.5"
                strokeLinecap="round"
                stroke="currentColor"
                fill="none"
                d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
              />
            </svg>

            {/* In-gauge text */}
            <div className="absolute inset-0 flex flex-col justify-center items-center">
              <span className="text-xl font-mono text-white font-black">{consensus.score}%</span>
              <span className="text-[8px] font-mono uppercase text-slate-400 mt-0.5 tracking-tighter">
                WIARYGODNOŚĆ
              </span>
            </div>
          </div>

          {/* Pointer needle simulation inside text */}
          <div className="mt-2 flex items-center gap-1">
            <span className="text-2xs font-mono text-slate-400 font-bold uppercase">Skala odczytu:</span>
            <span className={`text-2xs font-mono font-bold ${
              consensus.score >= 70 ? "text-emerald-400" : consensus.score <= 35 ? "text-rose-400" : "text-amber-400"
            }`}>
              {consensus.score >= 70 ? "KUPUJ" : consensus.score <= 35 ? "SPRZEDAJ" : "TRZYMAJ"}
            </span>
          </div>
        </div>

        {/* DECISION PILL & ACCUMULATOR PROGRESS BARS - Right Segment (8 Columns) */}
        <div className="md:col-span-8 space-y-3.5">
          <div className="space-y-1 text-left">
            <span className="text-[10px] uppercase font-mono tracking-wider text-slate-400 block font-semibold">
              KONSENSUS DECYZYJNY EKSPERTÓW:
            </span>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`px-4 py-1.5 rounded-lg text-xs font-bold font-mono tracking-wider ${recColorClass}`}>
                {recLabel}
              </span>
              
              <span className="text-[10px] text-slate-500 font-mono">
                Aktualizacja: {new Date(consensus.timestamp).toLocaleTimeString()}
              </span>
            </div>
            <p className="text-xs text-slate-300 font-sans leading-relaxed pt-1 select-none">
              {recDescription}
            </p>
          </div>

          {/* Distribution Bars */}
          <div className="space-y-1.5 p-3.5 bg-slate-950/60 rounded-xl border border-slate-850">
            <span className="text-[9.5px] uppercase font-mono tracking-widest text-slate-500 block font-bold">
              Głosowanie panelu eksperckiego (Rozkład procentowy):
            </span>

            <div className="flex h-3 w-full bg-slate-900 rounded-full overflow-hidden border border-slate-800">
              <div 
                className="h-full bg-emerald-500 transition-all duration-500" 
                style={{ width: `${consensus.breakdown.buy}%` }} 
                title={`Kupuj: ${consensus.breakdown.buy}%`}
              ></div>
              <div 
                className="h-full bg-amber-400 transition-all duration-500" 
                style={{ width: `${consensus.breakdown.hold}%` }} 
                title={`Trzymaj: ${consensus.breakdown.hold}%`}
              ></div>
              <div 
                className="h-full bg-rose-500 transition-all duration-500" 
                style={{ width: `${consensus.breakdown.sell}%` }} 
                title={`Sprzedaj: ${consensus.breakdown.sell}%`}
              ></div>
            </div>

            {/* Distribution Legends with direct visual indicators */}
            <div className="flex justify-between text-[10px] font-mono text-slate-400">
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded bg-emerald-500"></span> 
                Kupuj: <strong className="text-white">{consensus.breakdown.buy}%</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded bg-amber-400"></span> 
                Trzymaj: <strong className="text-white">{consensus.breakdown.hold}%</strong>
              </span>
              <span className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded bg-rose-500"></span> 
                Sprzedaj: <strong className="text-white">{consensus.breakdown.sell}%</strong>
              </span>
            </div>
          </div>
        </div>

      </div>

      {/* RENDER ACTIVE TAB WORKSPACE */}
      {activeTab === "experts" ? (
        <div className="space-y-2.5">
          <span className="text-2xs text-slate-500 uppercase font-mono tracking-widest block font-bold">
            Indywidualne Oceny Profesjonalne (Raporty i Prognozy):
          </span>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            {consensus.opinions.map((opinion, idx) => {
              let opColor = "text-amber-400 bg-amber-950/20";
              if (opinion.stance === "KUPUJ") opColor = "text-emerald-400 bg-emerald-950/20";
              if (opinion.stance === "SPRZEDAJ") opColor = "text-rose-400 bg-rose-950/20";

              return (
                <div 
                  key={idx} 
                  className={`p-3 bg-slate-950/65 rounded-xl border border-slate-850/80 flex flex-col justify-between text-left relative group hover:border-slate-700 transition`}
                >
                  <div className="space-y-1">
                    {/* Expert Title Segment */}
                    <div className="flex justify-between items-start gap-1">
                      <div>
                        {opinion.url ? (
                          <a 
                            href={opinion.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-xs font-bold text-cyan-400 hover:text-cyan-300 hover:underline flex items-center gap-1 block truncate max-w-[130px]"
                            title={opinion.name}
                          >
                            {opinion.name}
                            <ArrowUpRight className="w-2.5 h-2.5 flex-shrink-0" />
                          </a>
                        ) : (
                          <span className="text-xs font-bold text-slate-200 block truncate max-w-[130px]" title={opinion.name}>
                            {opinion.name}
                          </span>
                        )}
                        <span className="text-[9px] text-slate-500 block truncate max-w-[150px]" title={opinion.title}>
                          {opinion.title}
                        </span>
                      </div>
                      
                      {/* Expert vote badge */}
                      <span className={`px-2 py-0.5 rounded text-[8.5px] font-mono font-bold ${opColor}`}>
                        {opinion.stance}
                      </span>
                    </div>

                    {/* Quotation Commentary */}
                    <p className="text-[11px] text-slate-400 italic line-clamp-4 leading-relaxed pt-1.5 select-none hover:line-clamp-none duration-250 font-sans">
                      "{opinion.comment}"
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Prompt AI consensus */}
          <button
            onClick={getAiConsensusReport}
            className="w-full text-center py-2.5 mt-2 bg-gradient-to-r from-cyan-950/30 to-[#131c2f]/40 hover:from-cyan-950 hover:to-indigo-950/40 border border-[#6366f1]/40 text-slate-200 hover:text-white font-mono text-2xs uppercase tracking-wide rounded-xl transition flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-4.5 h-4.5 text-[#6366f1]" />
            Wygeneruj Głębszy Raport Konsensusu AI dla {activeSymbol} [Google Search]
          </button>
        </div>
      ) : (
        <div className="bg-slate-950 p-4 rounded-xl border border-slate-850 text-left space-y-3.5">
          <div className="flex justify-between items-center pb-2 border-b border-slate-900 text-xs font-mono">
            <span className="font-bold text-[#6366f1] flex items-center gap-1.5">
              <Sparkles className="w-4.5 h-4.5" />
              RAPORT KONSENSUSU SIECIOWEGO [GEMINI 3.5]
            </span>
            <span className="text-slate-500">
              {activeSymbol} Consensus Feed
            </span>
          </div>

          {aiLoading ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-xs font-mono text-slate-400">
              <RefreshCw className="w-8 h-8 animate-spin text-[#6366f1]" />
              <span>Odpytywanie globalnych opinii i trendów Google...</span>
            </div>
          ) : aiAnalysis ? (
            <div className="text-xs text-slate-300 font-sans leading-relaxed whitespace-pre-wrap max-h-[290px] overflow-y-auto pr-1">
              {aiAnalysis}
            </div>
          ) : (
            <div className="text-center py-12 space-y-3">
              <p className="text-xs text-slate-500 font-mono">
                Brak aktywnego wczytania uziemionego raportu sieci giełdowej.
              </p>
              <button
                onClick={getAiConsensusReport}
                className="px-4 py-2 bg-[#6366f1] hover:bg-[#4f46e5] text-white rounded-lg text-2xs font-mono uppercase transition"
              >
                Załaduj opinie botów i rynków
              </button>
            </div>
          )}
          
          <div className="text-[9.5px] font-mono text-slate-600 flex items-center gap-1 hover:text-slate-500 cursor-help pt-1.5 border-t border-slate-900 select-none">
            <Info className="w-3.5 h-3.5" />
            Wskazówka: System automatycznie uwzględnia aktualną cenę {activeSymbol} na giełdzie spot.
          </div>
        </div>
      )}

      {/* GROUNDING SOURCES */}
      {consensus.sources && consensus.sources.length > 0 && (
        <div className="mt-4 pt-3.5 border-t border-slate-800/80 text-left">
          <span className="text-2xs text-slate-550 uppercase font-mono tracking-widest block font-bold mb-2 flex items-center gap-1.5 select-none">
            <Info className="w-3.5 h-3.5 text-cyan-400" />
            Źródła i analizy rynkowe (Google Search Grounding):
          </span>
          <div className="flex flex-wrap gap-2">
            {consensus.sources.map((src, sIdx) => (
              <a
                key={sIdx}
                href={src.url}
                target="_blank"
                rel="noopener noreferrer"
                className="text-2xs text-slate-450 hover:text-cyan-400 bg-slate-950/70 hover:bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-850 hover:border-cyan-900/60 transition flex items-center gap-1 truncate max-w-[200px] sm:max-w-[280px]"
                title={src.title}
              >
                <span className="truncate">{src.title}</span>
                <ArrowUpRight className="w-2.5 h-2.5 flex-shrink-0" />
              </a>
            ))}
          </div>
        </div>
      )}

    </div>
  );
}

export const ExpertConsensusWidget = React.memo(
  ExpertConsensusWidgetComponent,
  (prevProps, nextProps) =>
    prevProps.selectedCoin?.symbol === nextProps.selectedCoin?.symbol &&
    prevProps.selectedCoin?.assetType === nextProps.selectedCoin?.assetType
);

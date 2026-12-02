import React, { useState } from "react";
import { BookOpen, X, Building2, Globe2, Info } from "lucide-react";
import { ALL_INDEX_DESCRIPTIONS, IndexDescription } from "../utils/indexDescriptions";

interface IndexGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRegionFilter?: "ALL" | "PL" | "EU";
}

export const IndexGuideModal: React.FC<IndexGuideModalProps> = ({
  isOpen,
  onClose,
  initialRegionFilter = "ALL",
}) => {
  const [regionFilter, setRegionFilter] = useState<"ALL" | "PL" | "EU">(initialRegionFilter);

  if (!isOpen) return null;

  const filtered: IndexDescription[] = ALL_INDEX_DESCRIPTIONS.filter((item) => {
    if (regionFilter === "PL") return item.region === "Polska (GPW)";
    if (regionFilter === "EU") return item.region !== "Polska (GPW)";
    return true;
  });

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-fade-in"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl max-h-[85vh] bg-slate-900 border border-slate-700 rounded-2xl shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-100">
                Przewodnik po indeksach giełdowych (Polska &amp; Europa)
              </h3>
              <p className="text-xs text-slate-400">
                Charakterystyka, metodologia i rola indeksów w celach edukacyjno-informacyjnych
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition cursor-pointer"
            aria-label="Zamknij przewodnik"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-slate-800/80 bg-slate-950/50 flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-1.5 p-0.5 bg-slate-950 border border-slate-800 rounded-lg text-xs font-mono">
            {([
              { id: "ALL", label: "Wszystkie (11)" },
              { id: "PL", label: "🇵🇱 Polska (GPW)" },
              { id: "EU", label: "🇪🇺 Europa (DAX / FTSE / Euro)" },
            ] as const).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setRegionFilter(tab.id)}
                className={`px-3 py-1.5 rounded-md transition cursor-pointer ${
                  regionFilter === tab.id
                    ? "bg-slate-800 text-cyan-400 font-bold"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
          <span className="text-[11px] text-slate-500 font-mono">
            Materiał edukacyjny — nie stanowi porady inwestycyjnej
          </span>
        </div>

        <div className="p-5 overflow-y-auto custom-scrollbar space-y-4">
          {filtered.map((idx) => (
            <div
              key={idx.symbol}
              className="bg-slate-950/60 border border-slate-800 rounded-xl p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="px-2 py-0.5 rounded bg-cyan-950 text-cyan-300 border border-cyan-800/60 text-xs font-mono font-bold">
                      {idx.symbol}
                    </span>
                    <h4 className="text-sm font-semibold text-slate-100">{idx.name}</h4>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 mt-1.5 text-[11px] text-slate-400 font-mono">
                    <span className="inline-flex items-center gap-1">
                      <Globe2 className="w-3.5 h-3.5 text-cyan-400" />
                      {idx.region}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Building2 className="w-3.5 h-3.5 text-emerald-400" />
                      {idx.exchange}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-300">
                      {idx.currency}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-900 border border-slate-800 text-indigo-300">
                      {idx.indexType}
                    </span>
                  </div>
                </div>
                <span className="text-[11px] font-mono text-slate-400 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                  {idx.constituentsCount}
                </span>
              </div>

              <p className="text-xs text-slate-200 leading-relaxed">{idx.summary}</p>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold mb-1">
                    Metodologia
                  </div>
                  <p className="text-slate-300 leading-relaxed">{idx.methodology}</p>
                </div>
                <div className="bg-slate-900/70 border border-slate-800/80 rounded-lg p-3">
                  <div className="text-[10px] font-mono uppercase tracking-wider text-slate-400 font-semibold mb-1">
                    Główne sektory
                  </div>
                  <p className="text-slate-300 leading-relaxed">{idx.keySectors}</p>
                </div>
              </div>

              <div className="flex items-start gap-2 bg-cyan-950/20 border border-cyan-800/30 rounded-lg p-3 text-xs text-slate-300">
                <Info className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-semibold text-cyan-300">Kontekst edukacyjny: </span>
                  {idx.investorNote}
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

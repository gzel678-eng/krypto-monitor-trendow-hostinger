import React, { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Transaction, AssetType } from "../types";
import { Brain, Smile, Activity, RefreshCw, AlertTriangle, AlertCircle, Quote } from "lucide-react";
import { buildAiRequestHeaders } from "../utils/aiHeaders";

interface InvestorJournalProps {
  transactions: Transaction[];
  activeAssetTab: AssetType;
  isDemoMode: boolean;
}

const InvestorJournalComponent: React.FC<InvestorJournalProps> = ({
  transactions,
  activeAssetTab,
  isDemoMode,
}) => {
  const [analysisText, setAnalysisText] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string>("");

  // Filter transactions for this mode & asset type
  const journalTx = transactions.filter(
    (t) => (t.isDemo || false) === isDemoMode && (t.assetType || "crypto") === activeAssetTab
  );

  const txWithNotes = journalTx.filter((t) => t.notes && t.notes.trim());

  // Emotion mappings
  const emotionEmojis: Record<string, string> = {
    CALM: "🧘",
    FOMO: "🚀",
    GREED: "🤑",
    FEAR: "😨",
    PANIC: "😱",
  };

  const emotionLabels: Record<string, string> = {
    CALM: "Spokój / Plan",
    FOMO: "FOMO / Pośpiech",
    GREED: "Chciwość",
    FEAR: "Strach",
    PANIC: "Panika / Ucieczka",
  };

  const emotionColors: Record<string, string> = {
    CALM: "bg-emerald-950/70 border-emerald-800/60 text-emerald-400",
    FOMO: "bg-violet-950/70 border-violet-800/60 text-violet-400",
    GREED: "bg-amber-950/70 border-amber-800/60 text-amber-400",
    FEAR: "bg-sky-950/70 border-sky-800/60 text-sky-400",
    PANIC: "bg-rose-950/70 border-rose-800/60 text-rose-450",
  };

  // Compute stats
  const emotionCounts: Record<string, number> = { CALM: 0, FOMO: 0, GREED: 0, FEAR: 0, PANIC: 0 };
  let totalEmotionsCount = 0;

  journalTx.forEach((tx) => {
    if (tx.emotion && tx.emotion in emotionCounts) {
      emotionCounts[tx.emotion]++;
      totalEmotionsCount++;
    }
  });

  const handleGenerateAnalysis = async () => {
    setLoading(true);
    setError("");
    setAnalysisText("");

    try {
      // Trigger behavioral analysis endpoint
      const response = await fetch("/api/behavioral-analysis", {
        method: "POST",
        headers: buildAiRequestHeaders(),
      });

      const data = await response.json();
      if (data.success) {
        setAnalysisText(data.analysis);
      } else {
        setError(data.error || "Wystąpił błąd podczas analizy.");
      }
    } catch (err) {
      setError("Nie udało się połączyć z serwerem.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Overview and Emotion Distribution */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
        {/* Left: Emotional Profile stats */}
        <div className="md:col-span-5 bg-slate-900 border border-slate-800 p-5 rounded-xl flex flex-col justify-between">
          <div>
            <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3.5 flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-cyan-400" />
              Twój Profil Emocjonalny ({isDemoMode ? "DEMO" : "REAL"})
            </h4>
            
            {totalEmotionsCount === 0 ? (
              <div className="text-center py-8 text-slate-500 font-mono text-xs">
                Zarejestruj transakcje z oznaczeniem emocji, aby zobaczyć profil psychologiczny.
              </div>
            ) : (
              <div className="space-y-2.5">
                {Object.entries(emotionCounts).map(([emotion, count]) => {
                  const pct = totalEmotionsCount > 0 ? Math.round((count / totalEmotionsCount) * 100) : 0;
                  if (count === 0) return null;
                  
                  return (
                    <div key={emotion} className="text-xs">
                      <div className="flex justify-between items-center mb-1 text-slate-300 font-mono">
                        <span className="flex items-center gap-1.5">
                          <span>{emotionEmojis[emotion]}</span>
                          <span>{emotionLabels[emotion]}</span>
                        </span>
                        <span className="font-bold">{pct}% ({count})</span>
                      </div>
                      <div className="h-2 w-full bg-slate-950 rounded-full overflow-hidden border border-slate-850">
                        <div
                          className={`h-full rounded-full ${
                            emotion === "CALM" ? "bg-emerald-500" :
                            emotion === "FOMO" ? "bg-violet-500" :
                            emotion === "GREED" ? "bg-amber-500" :
                            emotion === "FEAR" ? "bg-sky-500" :
                            "bg-rose-500"
                          }`}
                          style={{ width: `${pct}%` }}
                        ></div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-slate-800/80 pt-4 flex flex-col gap-2.5">
            <button
              onClick={handleGenerateAnalysis}
              disabled={loading || txWithNotes.length < 2}
              className="w-full py-2 bg-gradient-to-r from-cyan-600 to-indigo-600 hover:from-cyan-500 hover:to-indigo-500 text-white font-semibold text-xs rounded-lg transition flex items-center justify-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer shadow-lg shadow-cyan-950/20"
            >
              {loading ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Brain className="w-3.5 h-3.5" />
              )}
              Generuj Raport Behawioralny AI
            </button>
            
            {txWithNotes.length < 2 && (
              <p className="text-[10px] text-slate-500 font-mono text-center leading-normal">
                ⚠️ Dodaj przynajmniej **{2 - txWithNotes.length} transakcje** z notatkami, aby odblokować analizę AI.
              </p>
            )}
          </div>
        </div>

        {/* Right: AI Analysis Display */}
        <div className="md:col-span-7 bg-slate-900 border border-slate-800 p-5 rounded-xl flex flex-col min-h-[300px]">
          <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3 flex items-center gap-1.5">
            <Brain className="w-3.5 h-3.5 text-violet-400" />
            Opinia i Zalecenia Psychologa Finansowego AI
          </h4>

          {error && (
            <div className="p-3 bg-rose-950/40 border border-rose-800/50 rounded-lg text-xs text-rose-300 flex items-start gap-2 mb-3">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-450" />
              {error}
            </div>
          )}

          <div className="flex-1 overflow-y-auto max-h-[320px] bg-slate-950/80 border border-slate-850 rounded-lg p-4 text-xs text-slate-300 prose prose-invert prose-headings:text-slate-100 prose-strong:text-cyan-400 leading-relaxed font-sans">
            {analysisText ? (
              <ReactMarkdown>{analysisText}</ReactMarkdown>
            ) : loading ? (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 font-mono gap-2 py-10">
                <RefreshCw className="w-6 h-6 animate-spin text-cyan-400" />
                Trwa analiza Twojego dziennika przez Gemini AI...
              </div>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-slate-500 text-center py-10 gap-2 font-mono">
                <Smile className="w-8 h-8 text-slate-600" />
                <span>Twój raport psychologiczny pojawi się tutaj. Kliknij przycisk po lewej stronie, aby rozpocząć analizę.</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Transaction Notes list */}
      <div className="bg-slate-900 border border-slate-800 rounded-xl p-5">
        <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3.5">
          📓 Wpisy w Twoim Dzienniku Transakcji
        </h4>

        {journalTx.length === 0 ? (
          <div className="text-center py-8 text-slate-500 font-mono text-xs">
            Brak zarejestrowanych transakcji dla tego typu portfela. Dodaj kupno lub sprzedaż w zakładce portfela.
          </div>
        ) : (
          <div className="space-y-3 max-h-[400px] overflow-y-auto pr-1">
            {journalTx.map((tx) => {
              const isBuy = tx.type === "BUY";
              const dateStr = new Date(tx.date).toLocaleDateString();
              const timeStr = new Date(tx.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
              
              return (
                <div key={tx.id} className="bg-slate-950 p-4 rounded-xl border border-slate-850 flex flex-col gap-2.5">
                  <div className="flex flex-wrap justify-between items-center gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded text-[10px] font-mono font-bold ${
                        isBuy ? "bg-emerald-950/80 text-emerald-400 border border-emerald-800/40" : "bg-rose-950/80 text-rose-450 border border-rose-800/40"
                      }`}>
                        {isBuy ? "ZAKUP" : "SPRZEDAŻ"}
                      </span>
                      <strong className="text-slate-200 font-mono text-sm">{tx.symbol}</strong>
                      <span className="text-[10px] text-slate-500 font-mono">{dateStr} {timeStr}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      {tx.emotion && (
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 border rounded-lg text-2xs font-mono font-semibold ${emotionColors[tx.emotion]}`}>
                          <span>{emotionEmojis[tx.emotion]}</span>
                          <span>{emotionLabels[tx.emotion]}</span>
                        </span>
                      )}
                      
                      <div className="text-right text-xs font-mono text-slate-400">
                        {tx.amount} szt. @ {tx.price.toLocaleString()} {activeAssetTab === "gpw" ? "zł" : "$"}
                      </div>
                    </div>
                  </div>

                  {tx.notes ? (
                    <div className="bg-slate-900/40 p-2.5 rounded border border-slate-900 text-slate-350 text-xs flex gap-2">
                      <Quote className="w-4 h-4 text-slate-600 shrink-0" />
                      <p className="italic leading-relaxed">{tx.notes}</p>
                    </div>
                  ) : (
                    <div className="text-2xs text-slate-600 font-mono italic">
                      Brak dołączonych notatek. Możesz dodać notatki przy wpisywaniu nowych transakcji.
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export const InvestorJournal = React.memo(
  InvestorJournalComponent,
  (prevProps, nextProps) =>
    prevProps.transactions === nextProps.transactions &&
    prevProps.activeAssetTab === nextProps.activeAssetTab &&
    prevProps.isDemoMode === nextProps.isDemoMode
);

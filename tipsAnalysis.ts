import type { TechnicalMetrics } from "./marketData";
import type { RagHit } from "./rag";

export type TipRecommendation = "KUPUJ" | "TRZYMAJ" | "SPRZEDAJ" | "OBSERWUJ";
export type TipRiskLevel = "Niskie" | "Średnie" | "Wysokie";

export interface StructuredTips {
  recommendation: TipRecommendation;
  riskLevel: TipRiskLevel;
  support: number;
  resistance: number;
  stopLoss: number;
  takeProfit: number;
  summary: string;
  technicalReasoning: string;
  riskManagement: string;
  disclaimer: string;
}

export interface TipsPromptContext {
  coinSymbol: string;
  assetClass: string;
  intervalLabel: string;
  activeInterval: string;
  currentPrice: number;
  change24h: number;
  currencySym: string;
  currencySign: string;
  currencyPrefix: string;
  sourceHint: string;
  portfolioDesc: string;
  metricsText: string | null;
  ragContext: string | null;
}

const VALID_RECOMMENDATIONS: TipRecommendation[] = ["KUPUJ", "TRZYMAJ", "SPRZEDAJ", "OBSERWUJ"];
const VALID_RISK: TipRiskLevel[] = ["Niskie", "Średnie", "Wysokie"];

export function buildTipsUserPrompt(ctx: TipsPromptContext): string {
  return `Przygotuj rekomendację inwestycyjną dla ${ctx.assetClass} **${ctx.coinSymbol}**.
Horyzont: **${ctx.intervalLabel}** (${ctx.activeInterval}).

### DANE RYNKOWE (jedyne dozwolone źródło liczb)
- Aktualna cena: ${ctx.currencyPrefix}${ctx.currentPrice}${ctx.currencySign}
- Zmiana 24h: ${ctx.change24h}%
${ctx.metricsText ? `\n### WSKAŹNIKI TECHNICZNE (obliczone z danych historycznych)\n${ctx.metricsText}` : "\n(brak danych historycznych — ostrożnie oszacuj poziomy wokół aktualnej ceny)"}
${ctx.portfolioDesc}
${ctx.sourceHint}
${ctx.ragContext ? `\n### KONTEKST NEWSÓW (RAG — lokalny indeks)\n${ctx.ragContext}` : ""}

Zwróć WYŁĄCZNIE JSON zgodny ze schematem z instrukcji systemowej.
Poziomy support/resistance/stopLoss/takeProfit muszą być liczbami w ${ctx.currencySym} i spójne z DANYMI RYNKOWYMI.`;
}

function cleanJsonText(raw: string): string {
  let text = raw.trim();
  if (text.startsWith("```json")) text = text.slice(7);
  else if (text.startsWith("```")) text = text.slice(3);
  if (text.endsWith("```")) text = text.slice(0, -3);
  text = text.trim();

  const objectMatch = text.match(/\{[\s\S]*\}/);
  if (objectMatch) return objectMatch[0];

  const start = text.indexOf("{");
  if (start >= 0) {
    let fragment = text.slice(start);
    if (!fragment.trimEnd().endsWith("}")) {
      fragment = `${fragment.replace(/,\s*"[^"]*"?\s*:?\s*"[^"]*$/, "")}}`;
    }
    return fragment;
  }
  return text;
}

function normalizeRecommendation(value: unknown): TipRecommendation {
  const upper = String(value || "").toUpperCase().trim();
  if (upper.includes("KUP")) return "KUPUJ";
  if (upper.includes("SPRZED")) return "SPRZEDAJ";
  if (upper.includes("OBSERW")) return "OBSERWUJ";
  return "TRZYMAJ";
}

function normalizeRisk(value: unknown): TipRiskLevel {
  const text = String(value || "").toLowerCase();
  if (text.includes("nisk")) return "Niskie";
  if (text.includes("wysok")) return "Wysokie";
  return "Średnie";
}

function toNumber(value: unknown, fallback: number): number {
  const num = typeof value === "number" ? value : parseFloat(String(value).replace(",", "."));
  return Number.isFinite(num) ? num : fallback;
}

export function parseStructuredTips(raw: string, fallbackPrice: number): StructuredTips | null {
  try {
    const parsed = JSON.parse(cleanJsonText(raw));
    const recommendation = normalizeRecommendation(parsed.recommendation);
    if (!VALID_RECOMMENDATIONS.includes(recommendation)) return null;

    const riskLevel = normalizeRisk(parsed.riskLevel);
    if (!VALID_RISK.includes(riskLevel)) return null;

    return {
      recommendation,
      riskLevel,
      support: toNumber(parsed.support, fallbackPrice * 0.97),
      resistance: toNumber(parsed.resistance, fallbackPrice * 1.03),
      stopLoss: toNumber(parsed.stopLoss, fallbackPrice * 0.95),
      takeProfit: toNumber(parsed.takeProfit, fallbackPrice * 1.05),
      summary: String(parsed.summary || "").trim(),
      technicalReasoning: String(parsed.technicalReasoning || "").trim(),
      riskManagement: String(parsed.riskManagement || "").trim(),
      disclaimer: String(parsed.disclaimer || "Materiał ma charakter edukacyjny, nie stanowi rekomendacji inwestycyjnej.").trim(),
    };
  } catch {
    return null;
  }
}

export function formatStructuredTipsMarkdown(
  tips: StructuredTips,
  options: {
    coinSymbol: string;
    activeInterval: string;
    currencyPrefix: string;
    currencySign: string;
    metrics: TechnicalMetrics | null;
    ragHits: RagHit[];
    provider: string;
    model: string;
  }
): string {
  const fmt = (n: number) =>
    `${options.currencyPrefix}${n.toLocaleString(undefined, { maximumFractionDigits: 3 })}${options.currencySign}`;

  const recColor =
    tips.recommendation === "KUPUJ"
      ? "🟢"
      : tips.recommendation === "SPRZEDAJ"
        ? "🔴"
        : tips.recommendation === "OBSERWUJ"
          ? "🟡"
          : "🔵";

  const ragBlock =
    options.ragHits.length > 0
      ? `\n### 📰 Kontekst newsów (RAG)\n${options.ragHits
          .map((h) => `- **${h.title}** (${h.source}) — ${h.summary.slice(0, 120)}…`)
          .join("\n")}\n`
      : "";

  const metricsBlock = options.metrics
    ? `\n### 📈 Metryki obliczone lokalnie\n- RSI (14): **${options.metrics.rsi14 ?? "N/A"}**\n- Min/Max okresu: **${fmt(options.metrics.minPrice)}** / **${fmt(options.metrics.maxPrice)}**\n- Zmiana okresu: **${options.metrics.periodChangePercent}%**\n`
    : "";

  return `### ${recColor} Rekomendacja: **${tips.recommendation}** | Ryzyko: **${tips.riskLevel}**

**${options.coinSymbol}** · interwał **${options.activeInterval}** · model: \`${options.provider}/${options.model}\`

${tips.summary}

#### Poziomy techniczne
| Parametr | Wartość |
|---|---|
| Support | **${fmt(tips.support)}** |
| Resistance | **${fmt(tips.resistance)}** |
| Stop-loss | **${fmt(tips.stopLoss)}** |
| Take-profit | **${fmt(tips.takeProfit)}** |

#### Uzasadnienie techniczne
${tips.technicalReasoning}

#### Zarządzanie ryzykiem
${tips.riskManagement}
${metricsBlock}${ragBlock}
*${tips.disclaimer}*`;
}

export function buildAlgorithmicStructuredTips(
  coinSymbol: string,
  price: number,
  change24h: number,
  metrics: TechnicalMetrics | null
): StructuredTips {
  const support = metrics?.suggestedSupport ?? price * 0.952;
  const resistance = metrics?.suggestedResistance ?? price * 1.048;
  const rsi = metrics?.rsi14 ?? 50;

  let recommendation: TipRecommendation = "TRZYMAJ";
  let riskLevel: TipRiskLevel = "Średnie";
  if (rsi > 68 || change24h > 4) {
    recommendation = "OBSERWUJ";
    riskLevel = "Wysokie";
  } else if (rsi < 35 || change24h < -4) {
    recommendation = "KUPUJ";
    riskLevel = "Średnie";
  } else if (change24h > 2) {
    recommendation = "TRZYMAJ";
  }

  return {
    recommendation,
    riskLevel,
    support,
    resistance,
    stopLoss: price * 0.935,
    takeProfit: resistance,
    summary: `Programowa analiza ${coinSymbol} oparta na danych historycznych i zmianie 24h (${change24h}%).`,
    technicalReasoning: `RSI=${rsi}, support=${support.toFixed(2)}, resistance=${resistance.toFixed(2)}, zmiana okresu=${metrics?.periodChangePercent ?? "N/A"}%.`,
    riskManagement: "Ogranicz ekspozycję pojedynczej pozycji do małego udziału portfela; rozważ DCA zamiast jednorazowego wejścia.",
    disclaimer: "Materiał edukacyjny — nie stanowi rekomendacji inwestycyjnej.",
  };
}

export function formatRagContext(hits: RagHit[]): string | null {
  if (hits.length === 0) return null;
  return hits
    .map(
      (hit, idx) =>
        `${idx + 1}. [${hit.source}] ${hit.title}\n   ${hit.summary}\n   URL: ${hit.url || "brak"}`
    )
    .join("\n");
}

import { GoogleGenAI } from "@google/genai";
import type { Request } from "express";
import { fetchWithRetry } from "./fetchUtils";
import { copilotAdapter } from "./llm/copilotProvider";
import { generateCodexText } from "./llm/codexProvider";
import { getProviderSecret, listAvailableModels } from "./llm/providerCatalog";
import { isProviderId, LlmError, type ProviderId } from "./llm/providerSelection";
import { generateRemoteText } from "./llm/remoteProviders";

export type LlmTask = "tips" | "trends" | "news" | "consensus" | "behavioral-analysis";
export type LlmProvider = ProviderId;

export interface LlmGenerateOptions {
  task: LlmTask;
  useGoogleSearch?: boolean;
  responseMimeType?: string;
}

export interface LlmGenerateResult {
  text: string;
  sources: { title: string; url: string }[];
  provider: LlmProvider;
  model: string;
  usedGoogleSearch: boolean;
}

const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const LOCAL_LLM_BASE_URL = (process.env.LOCAL_LLM_BASE_URL || "http://127.0.0.1:11434/v1").replace(/\/$/, "");
const LOCAL_LLM_MODEL = process.env.LOCAL_LLM_MODEL || "qwen2.5:14b";
const LOCAL_LLM_API_KEY = process.env.LOCAL_LLM_API_KEY || "ollama";
const LOCAL_LLM_TEMPERATURE = Number(process.env.LOCAL_LLM_TEMPERATURE || "0.25");
const LOCAL_LLM_MAX_TOKENS = Number(process.env.LOCAL_LLM_MAX_TOKENS || "1800");
const GEMINI_TIMEOUT_MS = Number(process.env.GEMINI_TIMEOUT_MS || "90000");
const SERVER_LLM_DEFAULT = (process.env.LLM_PROVIDER || "local").toLowerCase() as LlmProvider;

const geminiClient = process.env.GEMINI_API_KEY
  ? new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: { 
        timeout: GEMINI_TIMEOUT_MS,
        headers: { "User-Agent": "kryptotrends-local" } 
      },
    })
  : null;

const SYSTEM_PROMPTS: Record<LlmTask, string> = {
  tips: `Jesteś asystentem analizy technicznej rynków finansowych. NIE jesteś licencjonowanym doradcą inwestycyjnym.

Zasady obowiązkowe:
1. Opieraj wnioski WYŁĄCZNIE na sekcjach DANE RYNKOWE i WSKAŹNIKI TECHNICZNE w zapytaniu użytkownika.
2. Nie wymyślaj cen ani wskaźników spoza podanych liczb. KONTEKST NEWSÓW (RAG) może wspierać narrację, ale nie zastępuje danych liczbowych.
3. Odpowiedz WYŁĄCZNIE poprawnym JSON (bez markdown, bez komentarzy, bez tekstu przed/po JSON) w schemacie:
{
  "recommendation": "KUPUJ" | "TRZYMAJ" | "SPRZEDAJ" | "OBSERWUJ",
  "riskLevel": "Niskie" | "Średnie" | "Wysokie",
  "support": number,
  "resistance": number,
  "stopLoss": number,
  "takeProfit": number,
  "summary": string,
  "technicalReasoning": string,
  "riskManagement": string,
  "disclaimer": string
}
4. recommendation musi być dokładnie jedną z czterech wartości enum.
5. support, resistance, stopLoss, takeProfit — liczby w walucie instrumentu, spójne z DANYMI RYNKOWYMI.
6. Pola tekstowe po polsku, zwięźle, bez hype'u i obietnic zysku.
7. disclaimer — jedno zdanie edukacyjne.`,

  trends: `Jesteś analitykiem sentymentu rynkowego. Nie jesteś doradcą inwestycyjnym.
Opieraj się na ogólnej wiedzy i kontekście słowa kluczowego. Nie podawaj fikcyjnych newsów jako faktów.
Struktura: poziom zainteresowania, narracje, korelacja z rynkiem, praktyczne wskazówki (bez gwarancji).
Odpowiadaj po polsku w Markdown.`,

  news: `Jesteś redaktorem wiadomości rynkowych. Zwracaj WYŁĄCZNIE poprawny JSON zgodny ze schematem z promptu.
Nie dodawaj komentarzy poza JSON. Jeśli nie masz pewności co do URL, użyj pustego stringa w polu url.`,

  consensus: `Jesteś analitykiem konsensusu rynkowego. Nie jesteś licencjonowanym doradcą inwestycyjnym.
Zwróć odpowiedź WYŁĄCZNIE jako poprawny kod JSON (bez markdown, bez znaków backticks, bez tekstu przed ani po JSON) zgodny z poniższym schematem:
{
  "recommendation": "KUPUJ" | "TRZYMAJ" | "SPRZEDAJ" | "OBSERWUJ",
  "score": number, // wiarygodność od 0 do 100
  "breakdown": {
    "buy": number,
    "hold": number,
    "sell": number
  }, // suma buy + hold + sell musi wynosić dokładnie 100
  "opinions": [
    {
      "name": "Nazwa źródła lub autor (np. Analityk XTB, Bankier.pl, Parkiet, Piotr Cieślak)",
      "title": "Tytuł artykułu lub profesjonalny tytuł (np. Analiza rynkowa, Komentarz giełdowy)",
      "stance": "KUPUJ" | "WSTRZYMAJ SIĘ" | "SPRZEDAJ",
      "comment": "1-2 zdania profesjonalnego komentarza po polsku na temat sytuacji rynkowej",
      "url": "Pełny link URL do artykułu źródłowego (jeśli jest dostępny w wynikach wyszukiwania, w przeciwnym razie puste)"
    }
  ], // wygeneruj dokładnie 3 różne opinie na podstawie prawdziwych źródeł finansowych (np. XTB, Bankier.pl, Parkiet, itp.) wyciągniętych z wyników wyszukiwania. Nie zmyślaj linków, jeśli ich nie znasz.
  "aiReasoning": "Zwięzły raport w formacie Markdown po polsku (2-3 krótkie akapity, argumenty za/przeciw, wnioski rynkowe)."
}
Rekomendacja oraz opinie muszą być w pełni spójne z najświeższymi faktami z wyszukiwarki. Priorytetowo traktuj analizy i wiadomości z oficjalnych portali finansowych, w tym w szczególności z xtb.com.`,

  "behavioral-analysis": `Jesteś psychologiem finansowym i doradcą behawioralnym.
Przeanalizuj emocje i błędy poznawcze inwestora na podstawie jego dziennika transakcji.
Odpowiedz po polsku w Markdown.`,
};

export function getLocalLlmModel(req?: Request): string {
  const reqModel = req?.headers["x-local-llm-model"] as string;
  if (reqModel?.trim()) return reqModel.trim();
  return LOCAL_LLM_MODEL;
}

export function getLlmConfig(req?: Request) {
  const provider = req ? resolveProvider(req) : SERVER_LLM_DEFAULT;
  const hasUserKey = req ? Boolean(getGeminiApiKey(req)) : Boolean(process.env.GEMINI_API_KEY);
  const requested = ((req?.headers["x-llm-provider-id"] || req?.headers["x-llm-provider"]) as string)?.toLowerCase() || "auto";
  const canUseGemini = hasUserKey || Boolean(process.env.GEMINI_API_KEY);

  return {
    provider,
    requestedProvider: requested,
    serverDefault: SERVER_LLM_DEFAULT,
    geminiModel: GEMINI_MODEL,
    localBaseUrl: LOCAL_LLM_BASE_URL,
    localModel: getLocalLlmModel(req),
    localTemperature: LOCAL_LLM_TEMPERATURE,
    hasGeminiKey: hasUserKey,
    hasServerGeminiKey: Boolean(process.env.GEMINI_API_KEY),
    canUseGemini,
    usesGoogleSearch: provider === "gemini",
  };
}

export function shouldUseGoogleSearch(req: Request): boolean {
  return resolveProvider(req) === "gemini";
}

function getGeminiApiKey(req: Request): string | null {
  if (process.env.GEMINI_API_KEY?.trim()) return process.env.GEMINI_API_KEY.trim();
  return null;
}

function resolveProvider(req: Request): LlmProvider {
  const requested = ((req.headers["x-llm-provider-id"] || req.headers["x-llm-provider"]) as string)?.toLowerCase();
  const hasKey = Boolean(getGeminiApiKey(req));

  if (requested && isProviderId(requested)) return requested;
  if (requested === "local") return "local";
  if (requested === "gemini") return hasKey ? "gemini" : "local";

  if (hasKey) return "gemini";
  return SERVER_LLM_DEFAULT === "gemini" && process.env.GEMINI_API_KEY ? "gemini" : "local";
}

function getGeminiClient(req: Request) {
  const apiKey = getGeminiApiKey(req);
  if (apiKey) {
    return new GoogleGenAI({
      apiKey,
      httpOptions: { 
        timeout: GEMINI_TIMEOUT_MS,
        headers: { "User-Agent": "kryptotrends-local" } 
      },
    });
  }
  return geminiClient;
}

export function isLlmAvailable(req: Request): boolean {
  const provider = resolveProvider(req);
  if (provider === "local") return true;
  if (provider === "gemini") return Boolean(getGeminiClient(req)) || Boolean(req.headers["x-llm-provider-id"]);
  return true;
}

const DEFAULT_MODELS: Record<ProviderId, string> = {
  local: process.env.LOCAL_LLM_MODEL || "qwen2.5:14b",
  gemini: process.env.GEMINI_MODEL || "gemini-2.5-flash",
  copilot: "gpt-4o",
  codex: "gpt-4o",
  openrouter: "google/gemini-2.5-flash",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-20241022",
};

async function selectedModel(req: Request, provider: ProviderId): Promise<string> {
  const defaultModel = DEFAULT_MODELS[provider] || "";
  const requestedHeader = (req.headers["x-llm-model-id"] as string)?.trim();
  const requested = requestedHeader || (provider === "local" ? getLocalLlmModel(req) : defaultModel);

  const target = requested || defaultModel;
  if (!target) throw new LlmError("MODEL_UNAVAILABLE");

  try {
    const models = await listAvailableModels(provider);
    if (models.includes(target)) return target;

    // Try fuzzy / normalized match (e.g. "models/gemini-2.5-flash" vs "gemini-2.5-flash", or tag suffixes)
    const normTarget = target.toLowerCase().replace(/^models\//, "");
    const matched = models.find((m) => m.toLowerCase().replace(/^models\//, "") === normTarget) ||
      models.find((m) => m.toLowerCase().includes(normTarget));
    if (matched) return matched;

    // If available model list is non-empty, use first model or target
    if (models.length > 0) {
      console.warn(`[LLM] Model "${target}" not explicitly listed for ${provider}. Using "${models[0]}".`);
      return models[0];
    }
  } catch (err) {
    console.warn(`[LLM] Listing models failed for ${provider}, continuing with target "${target}":`, err);
  }

  return target;
}

function isGeminiQuotaError(error: unknown): boolean {
  const msg = (error as any)?.message?.toLowerCase?.() || String(error).toLowerCase();
  return msg.includes("429") || msg.includes("quota") || msg.includes("resource_exhausted");
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timeoutId: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(`${label} timed out after ${timeoutMs}ms`)), timeoutMs);
  });

  return Promise.race([promise, timeout]).finally(() => clearTimeout(timeoutId));
}

function extractGroundingSources(response: any) {
  const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  return chunks
    .filter((chunk: any) => chunk.web?.uri)
    .map((chunk: any) => ({
      title: chunk.web.title || "Źródło",
      url: chunk.web.uri,
    }));
}

async function generateGeminiContent(
  activeAi: GoogleGenAI,
  modelName: string,
  systemPrompt: string,
  userPrompt: string,
  options: LlmGenerateOptions
) {
  const { useGoogleSearch = true, responseMimeType } = options;
  const combinedPrompt = `${systemPrompt}\n\n---\n\n${userPrompt}`;
  const attempts: Array<{ label: string; config: Record<string, unknown> }> = [];

  if (useGoogleSearch) {
    attempts.push({
      label: "googleSearch",
      config: {
        tools: [{ googleSearch: {} }],
        ...(responseMimeType ? { responseMimeType } : {}),
      },
    });
  }
  attempts.push({
    label: "plain",
    config: responseMimeType ? { responseMimeType } : {},
  });

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const response = await withTimeout(
        activeAi.models.generateContent({
          model: modelName,
          contents: combinedPrompt,
          config: attempt.config,
        }),
        GEMINI_TIMEOUT_MS,
        `Gemini ${attempt.label}`
      );
      return {
        text: response.text || "",
        sources: attempt.label === "googleSearch" ? extractGroundingSources(response) : [],
        usedGoogleSearch: attempt.label === "googleSearch",
      };
    } catch (err) {
      lastError = err;
      console.error(`Gemini attempt (${attempt.label}) failed:`, (err as any)?.message || err);
    }
  }
  throw lastError;
}

async function generateLocalContent(systemPrompt: string, userPrompt: string, modelName: string) {
  const response = await fetchWithRetry(`${LOCAL_LLM_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${LOCAL_LLM_API_KEY}`,
    },
    body: JSON.stringify({
      model: modelName,
      temperature: LOCAL_LLM_TEMPERATURE,
      max_tokens: LOCAL_LLM_MAX_TOKENS,
      messages: [
        { role: "system", content: systemPrompt },
        { role: "user", content: userPrompt },
      ],
    }),
  }, { timeoutMs: 120000, retries: 1, retryDelayMs: 1000 });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Local LLM HTTP ${response.status}: ${body.slice(0, 300)}`);
  }

  const json = (await response.json()) as any;
  const text = json?.choices?.[0]?.message?.content;
  if (!text) {
    throw new Error("Local LLM returned empty response");
  }

  return {
    text,
    sources: [] as { title: string; url: string }[],
    usedGoogleSearch: false,
  };
}

export async function generateLlmContent(
  req: Request,
  userPrompt: string,
  options: LlmGenerateOptions
): Promise<LlmGenerateResult> {
  const provider = resolveProvider(req);
  const systemPrompt = SYSTEM_PROMPTS[options.task];

  if (provider === "local") {
    const modelName = await selectedModel(req, provider);
    const result = await generateLocalContent(systemPrompt, userPrompt, modelName);
    return {
      ...result,
      provider: "local",
      model: modelName,
    };
  }

  if (provider === "copilot") {
    const modelName = await selectedModel(req, provider);
    const result = await copilotAdapter.generate(modelName, `${systemPrompt}\n\n${userPrompt}`);
    return { ...result, provider };
  }

  if (provider === "codex") {
    const modelName = await selectedModel(req, provider);
    const result = await generateCodexText(modelName, `${systemPrompt}\n\n${userPrompt}`);
    return { ...result, provider };
  }

  if (provider !== "gemini") {
    const modelName = await selectedModel(req, provider);
    const secret = await getProviderSecret(provider);
    if (!secret) throw new LlmError("AUTH_REQUIRED");
    const result = await generateRemoteText(provider, secret, modelName, [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);
    return { ...result, provider };
  }

  const geminiKey = await getProviderSecret("gemini");
  const activeAi = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : getGeminiClient(req);
  if (!activeAi) {
    throw new LlmError("AUTH_REQUIRED");
  }

  const modelName = await selectedModel(req, provider);
  const result = await generateGeminiContent(activeAi, modelName, systemPrompt, userPrompt, options);
  return {
    ...result,
    provider: "gemini",
    model: modelName,
  };
}

export interface LlmChatMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export async function generateLlmChat(
  req: Request,
  messages: LlmChatMessage[],
  systemPrompt: string
): Promise<LlmGenerateResult> {
  const provider = resolveProvider(req);

  if (provider === "local") {
    const modelName = await selectedModel(req, provider);
    const ollamaMessages = [
      { role: "system", content: systemPrompt },
      ...messages.map((m) => ({ role: m.role, content: m.content })),
    ];

    const response = await fetchWithRetry(`${LOCAL_LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${LOCAL_LLM_API_KEY}`,
      },
      body: JSON.stringify({
        model: modelName,
        temperature: LOCAL_LLM_TEMPERATURE,
        max_tokens: LOCAL_LLM_MAX_TOKENS,
        messages: ollamaMessages,
      }),
    }, { timeoutMs: 120000, retries: 1, retryDelayMs: 1000 });

    if (!response.ok) {
      const body = await response.text();
      throw new Error(`Local LLM HTTP ${response.status}: ${body.slice(0, 300)}`);
    }

    const json = (await response.json()) as any;
    const text = json?.choices?.[0]?.message?.content;
    if (!text) {
      throw new Error("Local LLM returned empty response");
    }

    return {
      text,
      sources: [] as { title: string; url: string }[],
      provider: "local",
      model: modelName,
      usedGoogleSearch: false,
    };
  }

  if (provider === "copilot") {
    const modelName = await selectedModel(req, provider);
    const transcript = messages.map((message) => `${message.role}: ${message.content}`).join("\n");
    const result = await copilotAdapter.generate(modelName, `${systemPrompt}\n\n${transcript}`);
    return { ...result, provider };
  }

  if (provider === "codex") {
    const modelName = await selectedModel(req, provider);
    const transcript = messages.map((message) => `${message.role}: ${message.content}`).join("\n");
    const result = await generateCodexText(modelName, `${systemPrompt}\n\n${transcript}`);
    return { ...result, provider };
  }

  if (provider !== "gemini") {
    const modelName = await selectedModel(req, provider);
    const secret = await getProviderSecret(provider);
    if (!secret) throw new LlmError("AUTH_REQUIRED");
    const result = await generateRemoteText(provider, secret, modelName, [
      { role: "system", content: systemPrompt },
      ...messages,
    ]);
    return { ...result, provider };
  }

  const geminiKey = await getProviderSecret("gemini");
  const activeAi = geminiKey ? new GoogleGenAI({ apiKey: geminiKey }) : getGeminiClient(req);
  if (!activeAi) {
    throw new LlmError("AUTH_REQUIRED");
  }

  const modelName = await selectedModel(req, provider);

  const geminiContents = messages.map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));

  const useGoogleSearch = shouldUseGoogleSearch(req);
  const attempts: Array<{ label: string; config: Record<string, unknown> }> = [];

  if (useGoogleSearch) {
    attempts.push({
      label: "googleSearch",
      config: {
        tools: [{ googleSearch: {} }],
        systemInstruction: systemPrompt,
      },
    });
  }
  attempts.push({
    label: "plain",
    config: {
      systemInstruction: systemPrompt,
    },
  });

  let lastError: unknown;
  for (const attempt of attempts) {
    try {
      const response = await withTimeout(
        activeAi.models.generateContent({
          model: modelName,
          contents: geminiContents,
          config: attempt.config,
        }),
        GEMINI_TIMEOUT_MS,
        `Gemini chat ${attempt.label}`
      );
      return {
        text: response.text || "",
        sources: attempt.label === "googleSearch" ? extractGroundingSources(response) : [],
        provider: "gemini",
        model: modelName,
        usedGoogleSearch: attempt.label === "googleSearch",
      };
    } catch (err) {
      lastError = err;
      console.error(`Gemini chat attempt (${attempt.label}) failed:`, (err as any)?.message || err);
    }
  }
  throw lastError;
}

export { isGeminiQuotaError };

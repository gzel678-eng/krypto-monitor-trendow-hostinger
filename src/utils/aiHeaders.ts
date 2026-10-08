export type LlmProviderChoice = "local" | "copilot" | "codex" | "openrouter" | "gemini" | "anthropic" | "openai";

const PROVIDER_STORAGE_KEY = "kryptotrends_llm_provider_id";
const MODEL_STORAGE_KEY = "kryptotrends_llm_model_id";
const LOCAL_MODEL_STORAGE_KEY = "kryptotrends_local_llm_model";
const PROVIDERS: LlmProviderChoice[] = ["local", "copilot", "codex", "openrouter", "gemini", "anthropic", "openai"];

export const DEFAULT_PROVIDER_MODELS: Record<LlmProviderChoice, string> = {
  local: "qwen2.5:14b",
  gemini: "gemini-2.5-flash",
  copilot: "gpt-4o",
  codex: "gpt-4o",
  openrouter: "google/gemini-2.5-flash",
  openai: "gpt-4o-mini",
  anthropic: "claude-3-5-haiku-20241022",
};

export function getStoredGeminiApiKey(): string {
  return localStorage.getItem("kryptotrends_gemini_api_key")?.trim() || "";
}

export function getStoredLlmProvider(): LlmProviderChoice {
  const stored = localStorage.getItem(PROVIDER_STORAGE_KEY) || localStorage.getItem("kryptotrends_llm_provider");
  return PROVIDERS.includes(stored as LlmProviderChoice) ? (stored as LlmProviderChoice) : "local";
}

export function setStoredLlmProvider(provider: LlmProviderChoice) {
  localStorage.setItem(PROVIDER_STORAGE_KEY, provider);
}

export function getStoredLocalLlmModel(): string {
  return localStorage.getItem(`kryptotrends_llm_model_id_local`) || localStorage.getItem(LOCAL_MODEL_STORAGE_KEY) || DEFAULT_PROVIDER_MODELS.local;
}

export function setStoredLocalLlmModel(model: string) {
  localStorage.setItem(LOCAL_MODEL_STORAGE_KEY, model);
  localStorage.setItem(`kryptotrends_llm_model_id_local`, model);
}

export function getStoredModel(provider?: LlmProviderChoice): string {
  const targetProvider = provider || getStoredLlmProvider();
  const perProviderKey = `kryptotrends_llm_model_id_${targetProvider}`;
  const savedModel = localStorage.getItem(perProviderKey);
  if (savedModel) return savedModel;

  if (targetProvider === "local") {
    return getStoredLocalLlmModel();
  }

  const legacyGlobalModel = localStorage.getItem(MODEL_STORAGE_KEY);
  if (legacyGlobalModel && targetProvider === getStoredLlmProvider()) {
    return legacyGlobalModel;
  }

  return DEFAULT_PROVIDER_MODELS[targetProvider] || "";
}

export function setStoredModel(model: string, provider?: LlmProviderChoice) {
  const targetProvider = provider || getStoredLlmProvider();
  const perProviderKey = `kryptotrends_llm_model_id_${targetProvider}`;
  localStorage.setItem(perProviderKey, model);
  if (targetProvider === getStoredLlmProvider()) {
    localStorage.setItem(MODEL_STORAGE_KEY, model);
  }
  if (targetProvider === "local") {
    localStorage.setItem(LOCAL_MODEL_STORAGE_KEY, model);
  }
}

export function buildAiRequestHeaders(extra?: HeadersInit): HeadersInit {
  const headers = new Headers(extra);
  if (!headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const provider = getStoredLlmProvider();
  headers.set("x-llm-provider-id", provider);
  const model = getStoredModel(provider);
  if (model) headers.set("x-llm-model-id", model);
  return headers;
}

export function getEffectiveProviderLabel(): string {
  const names: Record<LlmProviderChoice, string> = {
    local: "Ollama / Lokalny",
    copilot: "GitHub Copilot",
    codex: "ChatGPT (Codex)",
    openrouter: "OpenRouter",
    gemini: "Gemini API",
    anthropic: "Anthropic API",
    openai: "OpenAI API",
  };
  const provider = getStoredLlmProvider();
  const model = getStoredModel(provider);
  return `${names[provider]}${model ? `: ${model}` : ""}`;
}


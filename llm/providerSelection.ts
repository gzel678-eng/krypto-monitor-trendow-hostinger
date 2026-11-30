export const PROVIDER_IDS = ["local", "copilot", "codex", "openrouter", "gemini", "anthropic", "openai"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

export const DEFAULT_PROVIDER_MODELS: Record<ProviderId, string> = {
  local: "qwen2.5:14b",
  copilot: "gpt-4o",
  codex: "gpt-4o",
  openrouter: "google/gemini-2.5-flash",
  gemini: "gemini-2.5-flash",
  anthropic: "claude-3-5-haiku-20241022",
  openai: "gpt-4o-mini",
};

export class LlmError extends Error {
  constructor(public readonly code: string, message = code) {
    super(message);
    this.name = "LlmError";
  }
}

export function isProviderId(value: string): value is ProviderId {
  return PROVIDER_IDS.includes(value as ProviderId);
}

export function resolveLlmSelection(providerId: string, modelId: string, models: string[]) {
  if (!isProviderId(providerId)) throw new LlmError("PROVIDER_UNAVAILABLE");
  const requested = modelId.trim();
  const exact = models.find((model) => model === requested);
  if (exact) return { providerId, modelId: exact };

  const normalize = (model: string) => model.toLowerCase().replace(/^models\//, "");
  const matches = models.filter((model) => normalize(model) === normalize(requested));
  if (matches.length === 1) return { providerId, modelId: matches[0] };
  throw new LlmError("MODEL_UNAVAILABLE");
}

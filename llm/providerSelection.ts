export const PROVIDER_IDS = ["local", "copilot", "codex", "openrouter", "gemini", "anthropic", "openai"] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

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
  if (!models.includes(modelId)) throw new LlmError("MODEL_UNAVAILABLE");
  return { providerId, modelId };
}

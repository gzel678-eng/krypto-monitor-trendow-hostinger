import { createHash, randomBytes } from "node:crypto";
import { LlmError } from "./providerSelection";

export type PendingAuth = Map<string, { verifier: string; createdAt: number }>;
export const pendingOpenRouterAuth: PendingAuth = new Map();

export function createOpenRouterAuth(callbackUrl: string, pending: PendingAuth = pendingOpenRouterAuth) {
  const verifier = randomBytes(48).toString("base64url");
  const state = randomBytes(24).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  pending.set(state, { verifier, createdAt: Date.now() });
  const callback = new URL(callbackUrl);
  callback.searchParams.set("state", state);
  const url = new URL("https://openrouter.ai/auth");
  url.searchParams.set("callback_url", callback.toString());
  url.searchParams.set("code_challenge", challenge);
  url.searchParams.set("code_challenge_method", "S256");
  return { url: url.toString(), state, verifier };
}

export function consumeOpenRouterAuth(state: string, pending: PendingAuth = pendingOpenRouterAuth): string {
  const record = pending.get(state);
  pending.delete(state);
  if (!record || Date.now() - record.createdAt > 10 * 60 * 1000) throw new LlmError("AUTH_REQUIRED");
  return record.verifier;
}

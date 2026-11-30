import express from "express";
import { credentialStore } from "../llm/credentials";
import { getProviderSecret, listAvailableModels, PROVIDER_DETAILS } from "../llm/providerCatalog";
import { isProviderId, LlmError, PROVIDER_IDS } from "../llm/providerSelection";
import { consumeOpenRouterAuth, createOpenRouterAuth } from "../llm/openrouterAuth";
import { getLlmConfig } from "../llm";
import { getRagStatus } from "../rag";

function llmHttpError(res: express.Response, error: unknown) {
  const code = error instanceof LlmError ? error.code : "PROVIDER_UNAVAILABLE";
  const status = code === "AUTH_REQUIRED" ? 401 : code === "MODEL_UNAVAILABLE" ? 404 : code === "RATE_LIMITED" ? 429 : 502;
  res.status(status).json({ success: false, error: { code, message: code } });
}

export function createLlmRouter(
  localMutation: express.RequestHandler,
  onCredentialsChanged: () => void
) {
  const router = express.Router();

  router.get("/api/llm/config", (req, res) => {
    res.json({ success: true, config: { ...getLlmConfig(req), rag: getRagStatus() } });
  });

  router.get("/api/llm/providers", async (_req, res) => {
    const providers = await Promise.all(PROVIDER_IDS.map(async (id) => ({
      id,
      ...PROVIDER_DETAILS[id],
      connected: id === "local" ? true : id === "copilot" || id === "codex" ? null : Boolean(await getProviderSecret(id).catch(() => null)),
    })));
    res.json({ success: true, credentialMode: process.env.KRYPTOTRENDS_CREDENTIALS_MODE === "environment" ? "environment" : "keyring", providers });
  });

  router.get("/api/llm/providers/:id/models", async (req, res) => {
    if (!isProviderId(req.params.id)) return res.status(404).json({ success: false, error: { code: "PROVIDER_UNAVAILABLE" } });
    try {
      const models = await listAvailableModels(req.params.id);
      res.json({ success: true, models: models.map((id) => ({ id, label: id })) });
    } catch (error) { llmHttpError(res, error); }
  });

  router.post("/api/llm/connections/:id/key", localMutation, async (req, res) => {
    if (process.env.KRYPTOTRENDS_CREDENTIALS_MODE === "environment") {
      return res.status(409).json({ success: false, error: { code: "ENVIRONMENT_MANAGED", message: "Klucz API skonfiguruj w pliku .env na serwerze i uruchom ponownie kontener." } });
    }
    const providerId = req.params.id;
    if (!isProviderId(providerId) || providerId === "local" || providerId === "copilot" || providerId === "codex") {
      return res.status(400).json({ success: false, error: { code: "INVALID_REQUEST" } });
    }
    const key = req.body?.key;
    if (typeof key !== "string" || key.trim().length < 8 || key.length > 8192) {
      return res.status(400).json({ success: false, error: { code: "INVALID_REQUEST" } });
    }
    try {
      await credentialStore.set(providerId, key.trim());
      onCredentialsChanged();
      res.json({ success: true });
    } catch (error) { llmHttpError(res, error); }
  });

  router.post("/api/llm/connections/:id/test", localMutation, async (req, res) => {
    if (!isProviderId(req.params.id)) return res.status(400).json({ success: false, error: { code: "INVALID_REQUEST" } });
    try {
      const models = await listAvailableModels(req.params.id);
      res.json({ success: true, modelCount: models.length });
    } catch (error) { llmHttpError(res, error); }
  });

  router.post("/api/llm/connections/:id/disconnect", localMutation, async (req, res) => {
    if (process.env.KRYPTOTRENDS_CREDENTIALS_MODE === "environment") {
      return res.status(409).json({ success: false, error: { code: "ENVIRONMENT_MANAGED", message: "Usuń klucz z pliku .env na serwerze i uruchom ponownie kontener." } });
    }
    if (!isProviderId(req.params.id) || req.params.id === "local" || req.params.id === "copilot" || req.params.id === "codex") {
      return res.status(400).json({ success: false, error: { code: "INVALID_REQUEST" } });
    }
    try {
      await credentialStore.delete(req.params.id);
      onCredentialsChanged();
      res.json({ success: true });
    } catch (error) { llmHttpError(res, error); }
  });

  router.post("/api/llm/connections/openrouter/start", localMutation, (req, res) => {
    const auth = createOpenRouterAuth(`${req.protocol}://${req.get("host")}/api/llm/connections/openrouter/callback`);
    res.json({ success: true, url: auth.url });
  });

  router.get("/api/llm/connections/openrouter/callback", async (req, res) => {
    const code = String(req.query.code || "");
    const state = String(req.query.state || "");
    try {
      if (!code) throw new LlmError("AUTH_REQUIRED");
      const verifier = consumeOpenRouterAuth(state);
      const response = await fetch("https://openrouter.ai/api/v1/auth/keys", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new LlmError("AUTH_REQUIRED");
      const data = await response.json() as { key?: string };
      if (!data.key) throw new LlmError("AUTH_REQUIRED");
      await credentialStore.set("openrouter", data.key);
      onCredentialsChanged();
      res.type("html").send("<p>OpenRouter połączony. Możesz zamknąć tę kartę i wrócić do aplikacji.</p>");
    } catch {
      res.status(400).type("html").send("<p>Nie udało się połączyć OpenRouter. Wróć do aplikacji i spróbuj ponownie.</p>");
    }
  });

  router.get("/api/rag/status", (_req, res) => {
    res.json({ success: true, rag: getRagStatus() });
  });

  return router;
}

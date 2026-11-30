import assert from "node:assert/strict";
import { createOpenRouterAuth, consumeOpenRouterAuth } from "../llm/openrouterAuth";

const pending = new Map<string, { verifier: string; createdAt: number }>();
const auth = createOpenRouterAuth("http://127.0.0.1:3005/callback", pending);
const url = new URL(auth.url);
assert.equal(url.host, "openrouter.ai");
assert.equal(url.searchParams.get("code_challenge_method"), "S256");
assert.equal(consumeOpenRouterAuth(auth.state, pending), auth.verifier);
assert.throws(() => consumeOpenRouterAuth(auth.state, pending), { code: "AUTH_REQUIRED" });

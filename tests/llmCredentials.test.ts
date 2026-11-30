import assert from "node:assert/strict";
import { createCredentialStore } from "../llm/credentials";

const values = new Map<string, string>();
const store = createCredentialStore((service, account) => {
  assert.equal(service, "krypto-monitor-trendow");
  return {
    getPassword: () => values.get(account) ?? null,
    setPassword: (value: string) => { values.set(account, value); },
    deletePassword: () => { values.delete(account); },
  };
});
assert.equal(await store.get("gemini"), null);
await store.set("gemini", "sentinel-secret");
assert.equal(await store.get("gemini"), "sentinel-secret");
await store.delete("gemini");
assert.equal(await store.get("gemini"), null);

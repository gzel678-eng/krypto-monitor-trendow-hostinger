import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Codex } from "@openai/codex-sdk";

const directory = mkdtempSync(join(tmpdir(), "krypto-codex-probe-"));
const codex = new Codex();
const thread = codex.startThread({
  sandboxMode: "read-only",
  workingDirectory: directory,
  skipGitRepoCheck: true,
  approvalPolicy: "never",
  networkAccessEnabled: false,
  webSearchMode: "disabled",
});
const result = await thread.run("Odpowiedz tylko poprawnym JSON: {\"status\":\"ok\"}. Nie używaj narzędzi.");
assert.deepEqual(JSON.parse(result.finalResponse), { status: "ok" });
console.log("Codex SDK subscription probe: JSON response received");

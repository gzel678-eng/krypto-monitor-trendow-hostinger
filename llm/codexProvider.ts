import { spawn } from "node:child_process";
import { mkdtempSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Codex } from "@openai/codex-sdk";
import { LlmError } from "./providerSelection";

type ModelResponse = { data?: Array<{ id?: string; hidden?: boolean; inputModalities?: string[] }>; nextCursor?: string | null };

export function modelIdsFromCodexResponse(response: ModelResponse): string[] {
  return (response.data || [])
    .filter((model) => !model.hidden && (!model.inputModalities || model.inputModalities.includes("text")))
    .map((model) => model.id)
    .filter((id): id is string => Boolean(id));
}

export function listCodexModels(): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = spawn("codex", ["app-server", "--listen", "stdio://"], {
      windowsHide: true, stdio: ["pipe", "pipe", "pipe"],
    });
    const models: string[] = [];
    let buffer = "";
    let requestId = 2;
    let done = false;
    const finish = (error?: unknown) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill();
      if (error) reject(error instanceof LlmError ? error : new LlmError("AUTH_REQUIRED"));
      else resolve([...new Set(models)].sort());
    };
    const send = (message: unknown) => child.stdin.write(`${JSON.stringify(message)}\n`);
    const timer = setTimeout(() => finish(new LlmError("PROVIDER_UNAVAILABLE")), 30000);
    child.on("error", finish);
    child.on("exit", (code) => { if (!done) finish(new LlmError(code === 0 ? "PROVIDER_UNAVAILABLE" : "AUTH_REQUIRED")); });
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (chunk: string) => {
      buffer += chunk;
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline).trim();
        buffer = buffer.slice(newline + 1);
        if (!line) continue;
        let message: any;
        try { message = JSON.parse(line); } catch { continue; }
        if (message.id === 1) {
          if (message.error) return finish(new LlmError("AUTH_REQUIRED"));
          send({ method: "initialized", params: {} });
          send({ method: "model/list", id: requestId, params: { limit: 100, includeHidden: false } });
        } else if (message.id === requestId) {
          if (message.error) return finish(new LlmError("AUTH_REQUIRED"));
          models.push(...modelIdsFromCodexResponse(message.result || {}));
          const cursor = message.result?.nextCursor;
          if (cursor) {
            requestId++;
            send({ method: "model/list", id: requestId, params: { limit: 100, cursor, includeHidden: false } });
          } else finish();
        }
      }
    });
    send({ method: "initialize", id: 1, params: { clientInfo: { name: "krypto_monitor", title: "Krypto Monitor", version: "1.0.0" } } });
  });
}

export async function generateCodexText(model: string, prompt: string) {
  const directory = mkdtempSync(join(tmpdir(), "krypto-codex-"));
  try {
    const codex = new Codex();
    const thread = codex.startThread({
      model,
      sandboxMode: "read-only",
      workingDirectory: directory,
      skipGitRepoCheck: true,
      approvalPolicy: "never",
      networkAccessEnabled: false,
      webSearchMode: "disabled",
    });
    const result = await thread.run(`${prompt}\n\nNie używaj narzędzi. Odpowiedz wyłącznie na podstawie przekazanych danych.`);
    const text = result.finalResponse;
    if (!text?.trim()) throw new LlmError("INVALID_OUTPUT");
    return { text, model, sources: [], usedGoogleSearch: false as const };
  } finally {
    try { rmdirSync(directory); } catch { /* Sesja może jeszcze zwalniać pliki tymczasowe. */ }
  }
}

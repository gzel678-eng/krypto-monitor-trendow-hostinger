import { CopilotClient } from "@github/copilot-sdk";
import { LlmError } from "./providerSelection";

type CopilotClientLike = {
  start(): Promise<unknown>;
  stop(): Promise<unknown>;
  listModels(): Promise<Array<{ id: string; name: string }>>;
  createSession(config: { model: string; availableTools: string[] }): Promise<{
    sessionId: string;
    sendAndWait(options: { prompt: string }, timeout?: number): Promise<{ data: { content: string } } | undefined>;
  }>;
  deleteSession(id: string): Promise<unknown>;
};

export function createCopilotAdapter(
  clientFactory: () => CopilotClientLike = () => new CopilotClient({ mode: "empty", useLoggedInUser: true })
) {
  return {
    async listModels(): Promise<string[]> {
      const client = clientFactory();
      try {
        await client.start();
        return (await client.listModels()).map((model) => model.id).sort();
      } catch {
        throw new LlmError("AUTH_REQUIRED");
      } finally {
        await client.stop();
      }
    },
    async generate(model: string, prompt: string): Promise<{ text: string; model: string; sources: []; usedGoogleSearch: false }> {
      const client = clientFactory();
      let sessionId: string | null = null;
      try {
        await client.start();
        const session = await client.createSession({ model, availableTools: [] });
        sessionId = session.sessionId;
        const response = await session.sendAndWait({ prompt }, 120000);
        const text = response?.data.content;
        if (!text?.trim()) throw new LlmError("INVALID_OUTPUT");
        return { text, model, sources: [], usedGoogleSearch: false };
      } catch (error) {
        if (error instanceof LlmError) throw error;
        throw new LlmError("AUTH_REQUIRED");
      } finally {
        if (sessionId) await client.deleteSession(sessionId).catch(() => undefined);
        await client.stop();
      }
    },
  };
}

export const copilotAdapter = createCopilotAdapter();

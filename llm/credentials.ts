import { Entry } from "@napi-rs/keyring";
import type { ProviderId } from "./providerSelection";

type KeyringEntry = {
  getPassword(): string | null;
  setPassword(value: string): void;
  deletePassword(): void;
};

export interface CredentialStore {
  get(providerId: ProviderId): Promise<string | null>;
  set(providerId: ProviderId, secret: string): Promise<void>;
  delete(providerId: ProviderId): Promise<void>;
}

export function createCredentialStore(
  createEntry: (service: string, account: string) => KeyringEntry =
    (service, account) => new Entry(service, account)
): CredentialStore {
  const entry = (providerId: ProviderId) => createEntry("krypto-monitor-trendow", providerId);
  return {
    async get(providerId) {
      try {
        return entry(providerId).getPassword();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (/not found|no matching entry|credential not found/i.test(message)) return null;
        throw error;
      }
    },
    async set(providerId, secret) {
      entry(providerId).setPassword(secret);
    },
    async delete(providerId) {
      try {
        entry(providerId).deletePassword();
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (!/not found|no matching entry|credential not found/i.test(message)) throw error;
      }
    },
  };
}

export const credentialStore = createCredentialStore();

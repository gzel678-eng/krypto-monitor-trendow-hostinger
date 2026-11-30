# Integracja dostawców LLM — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. This workspace has no `.git` directory; omit commit steps until it becomes a repository.

**Goal:** Umożliwić wybór wszystkich modeli udostępnionych przez podłączone konta Ollama, Copilot, OpenRouter, Gemini API, Anthropic API i OpenAI API, z jawnym sposobem autoryzacji i rozliczania.

**Architecture:** Serwer Express ma rejestr adapterów o wspólnym kontrakcie, przechowuje poświadczenia w magazynie Windows i dostarcza katalog modeli. UI wybiera `providerId` i `modelId`; aktualne dane rynkowe i źródła są przygotowywane przed wywołaniem modelu. Osadzanie RAG jest konfigurowane niezależnie.

**Tech Stack:** Node.js, TypeScript, Express, React, Vite, Ollama OpenAI-compatible API, Google GenAI SDK, Copilot SDK, Windows Credential Manager przez `@napi-rs/keyring`.

**Spec:** `docs/superpowers/specs/2026-09-26-llm-providers-design.md`

## Global Constraints

- Serwer pozostaje na `127.0.0.1`; poświadczenia pozostają poza katalogiem OneDrive i bazą projektu.
- Klucze API i tokeny OAuth nie przechodzą w nagłówkach zwykłych żądań generowania ani nie wracają z endpointów konfiguracji.
- Brak cichego przełączenia na inny dostawcę lub płatny model.
- Wyszukiwanie źródeł i model osadzania RAG działają niezależnie od wyboru modelu tekstowego.
- Modele są dostępne tylko według aktualnych uprawnień konta i możliwości integracji.
- Uruchamianie serwera w tle nie otwiera widocznego PowerShella.

## Review Focus

1. Wybór modelu nieistniejącego lub cofniętego przez dostawcę zwraca `MODEL_UNAVAILABLE` bez wywołania API (Task 1).
2. Uszkodzony wpis magazynu poświadczeń nie wycieka do HTTP ani logów i daje `AUTH_REQUIRED` (Task 2).
3. Wygaśnięty token OpenRouter lub Copilot nie uruchamia innego, płatnego dostawcy (Tasks 3 i 4).
4. Zmiana modelu osadzania nie porównuje wektorów z poprzedniego indeksu (Task 5).
5. Odpowiedź LLM zawierająca niepoprawny JSON kończy się `INVALID_OUTPUT`, a UI pokazuje błąd bez fikcyjnej analizy (Tasks 1 i 6).

---

### Task 1: Kontrakt adapterów i jawny wybór modelu

**Files:** Create `llm/providers/types.ts`, `llm/providers/registry.ts`, `tests/llmRouting.test.ts`; modify `llm.ts`, `server.ts`, `src/utils/aiHeaders.ts`, `package.json`.

**Interfaces:** `ProviderId = "local" | "copilot" | "openrouter" | "gemini" | "anthropic" | "openai"`; `ModelInfo = { id: string; label: string; capabilities: { json: boolean; webSearch: boolean }; billing: "local" | "subscription" | "api" }`; `LlmAdapter = { id; listModels(context): Promise<ModelInfo[]>; checkConnection(context): Promise<boolean>; generateText(context, prompt, options): Promise<LlmGenerateResult>; generateChat(context, messages, systemPrompt): Promise<LlmGenerateResult> }`. `ProviderContext` zawiera identyfikator połączenia i `getSecret`, bez sekretu w obiekcie żądania HTTP.

- [ ] **Step 1:** Dodać test wyboru istniejącego modelu, odrzucenia nieznanego modelu oraz braku fallbacku. Przykład asercji:

```ts
assert.equal(await routeModel({ providerId: "local", modelId: "qwen2.5:14b" }, fakeRegistry).modelId, "qwen2.5:14b");
await assert.rejects(routeModel({ providerId: "openai", modelId: "missing" }, fakeRegistry), { code: "MODEL_UNAVAILABLE" });
assert.equal(fakeRegistry.local.generateTextCalls, 0);
```

- [ ] **Step 2:** Uruchomić `npx tsx tests/llmRouting.test.ts`; oczekiwany brak implementacji `routeModel`.
- [ ] **Step 3:** Zaimplementować rejestr i walidację wyboru. `generateLlmContent` oraz `generateLlmChat` wywołują wyłącznie wybrany adapter; stary nagłówek `x-llm-provider` obsługuje kompatybilność przejściową. Nowe nagłówki `x-llm-provider-id` i `x-llm-model-id` są odczytywane przez wspólny resolver. Zdefiniować `LlmError` z `code`, bez treści żądania i sekretu.

```ts
const adapter = registry.get(providerId);
if (!adapter) throw new LlmError("PROVIDER_UNAVAILABLE");
const models = await adapter.listModels(context);
if (!models.some((model) => model.id === modelId)) throw new LlmError("MODEL_UNAVAILABLE");
return { adapter, modelId };
```

- [ ] **Step 4:** Walidować wyjścia JSON dla `tips`, `news` i `consensus` na granicy istniejących parserów w `tipsAnalysis.ts` / `server.ts`; błąd parsowania mapować na `INVALID_OUTPUT`. Sprawdzić w teście tekst `"not-json"`.
- [ ] **Step 5:** Uruchomić `npx tsx tests/llmRouting.test.ts`, `npm run lint` i istniejące `npm test`. Naprawić regresje bez zmiany logiki analiz.

### Task 2: Magazyn poświadczeń i endpointy połączeń

**Files:** Create `llm/credentials.ts`, `llm/connections.ts`, `tests/llmCredentials.test.ts`; modify `server.ts`, `package.json`, `package-lock.json`, `.env.example_`, `.gitignore`.

**Interfaces:** `CredentialStore = { get(providerId): Promise<string | null>; set(providerId, secret): Promise<void>; delete(providerId): Promise<void> }`. Produkcyjna implementacja używa `Entry("krypto-monitor-trendow", providerId)` z `@napi-rs/keyring`; testy wstrzykują pamięciową implementację. `GET /api/llm/connections` zwraca tylko `{ providerId, connected, authMode, billing }`.

- [ ] **Step 1:** Testować zapis/odczyt/usunięcie, brak sekretu w wyniku `GET /api/llm/connections`, błąd magazynu i `Origin` różny od lokalnego hosta. Test błędu sprawdza, że JSON i log nie zawierają wartości `sentinel-secret`.
- [ ] **Step 2:** Uruchomić `npx tsx tests/llmCredentials.test.ts`; oczekiwane nieistniejące moduły.
- [ ] **Step 3:** Zainstalować `@napi-rs/keyring`; w `credentials.ts` opakować `Entry.getPassword/setPassword/deletePassword` w asynchroniczny kontrakt. Nie uruchamiać `PowerShell` ani `cmdkey` do pobierania sekretów. Jeżeli natywna biblioteka nie działa na tej instalacji Windows, zatrzymać tę część i zgłosić konkretny błąd; nie zapisywać kluczy jawnym tekstem.

```ts
const entry = new Entry("krypto-monitor-trendow", providerId);
const secret = entry.getPassword();
```

- [ ] **Step 4:** Dodać `POST /api/llm/connections/:id/key`, `POST /api/llm/connections/:id/test`, `POST /api/llm/connections/:id/disconnect`; walidować identyfikator, długość klucza, `Origin` i typ treści. Odpowiedź ma tylko status; błędy `AUTH_REQUIRED`, `PROVIDER_UNAVAILABLE` i `INVALID_REQUEST`. Test endpointów wywołać przez lokalny test serwera bez dostępu do sieci.
- [ ] **Step 5:** Dodać migrację klucza Gemini po kliknięciu „Przenieś klucz” w UI: pojedynczy `POST`, potem `localStorage.removeItem("kryptotrends_gemini_api_key")`; po niepowodzeniu zachować stary klucz i pokazać błąd. Na serwerze usunąć odczyt `x-gemini-api-key` z normalnych żądań po zakończeniu migracji.
- [ ] **Step 6:** Uruchomić test poświadczeń, `npm run lint` i `npm run build`; sprawdzić, że żaden endpoint nie zwraca klucza.

### Task 3: Adaptery Ollama, Gemini API, OpenRouter, Anthropic API i OpenAI API

**Files:** Create `llm/providers/local.ts`, `gemini.ts`, `openrouter.ts`, `anthropic.ts`, `openai.ts`, `tests/llmAdapters.test.ts`; modify `llm.ts`, `package.json`, `package-lock.json`.

**Interfaces:** Każdy moduł eksportuje `create...Adapter(): LlmAdapter`. `listModels` zwraca `ModelInfo[]`. `generateText` i `generateChat` zwracają `{ text, sources, provider, model, usedGoogleSearch, usage? }` zgodnie z istniejącym `LlmGenerateResult`, rozszerzonym o `usage` i `capabilitiesUsed`.

- [ ] **Step 1:** Testować przez podstawiony `fetch` lub klient SDK: katalog modeli, poprawny payload, 401, 429, timeout, pustą odpowiedź oraz to, że żaden adapter nie przejmuje klucza innego dostawcy. Sprawdzić model spoza listy i źródła tylko wtedy, gdy naprawdę zwrócił je dostawca.
- [ ] **Step 2:** Uruchomić `npx tsx tests/llmAdapters.test.ts`; oczekiwany brak adapterów.
- [ ] **Step 3:** Przenieść obecną implementację Ollama i Gemini z `llm.ts` do adapterów bez zmiany promptów. Ollama listuje lokalne modele przez `GET /api/tags`; Gemini przez `GoogleGenAI.models.list()`. Zachować zmienne `LOCAL_LLM_*`, `GEMINI_MODEL` i `GEMINI_API_KEY` jako kompatybilne wartości domyślne.
- [ ] **Step 4:** OpenRouter: `GET https://openrouter.ai/api/v1/models`, `POST https://openrouter.ai/api/v1/chat/completions`; token z magazynu jako `Authorization: Bearer`. Dodać `POST /api/llm/connections/openrouter/start` i `GET /api/llm/connections/openrouter/callback` z PKCE S256, jednorazowym `state` i weryfikacją `code_verifier`; wymienić kod na klucz w `POST https://openrouter.ai/api/v1/auth/keys`. Ograniczyć callback do `127.0.0.1`.

```ts
const challenge = createHash("sha256").update(verifier).digest("base64url");
if (callbackState !== pending.state) throw new LlmError("AUTH_REQUIRED");
```

- [ ] **Step 5:** Anthropic: oficjalny `@anthropic-ai/sdk`, `models.list()` i `messages.create()`, mapowanie system promptu, treści i `max_tokens`. OpenAI: oficjalny `openai`, `models.list()` i `responses.create()`, odczyt `output_text`. Klucze pochodzą tylko z `CredentialStore` lub zmiennych środowiska; wybór modelu musi przejść walidację katalogu.
- [ ] **Step 6:** Dodać ograniczone ponawianie tylko przejściowych błędów 429/5xx, respektując `Retry-After`; nie ponawiać 401/403 ani błędnego JSON. Uruchomić testy adapterów, `npm run lint`, `npm run build`.

### Task 4: Copilot na istniejącej subskrypcji

**Files:** Create `llm/providers/copilot.ts`, `tests/copilotAdapter.test.ts`; modify `llm/providers/registry.ts`, `llm/connections.ts`, `package.json`, `package-lock.json`, `.env.example_`.

**Interfaces:** `createCopilotAdapter(clientFactory): LlmAdapter`. Fabryka zwraca klienta Copilot SDK z `listModels`, `createSession`, `sendAndWait`, `stop`. Kontekst nie zawiera API key modelu. `authMode = "copilot-subscription"`.

- [ ] **Step 1:** Dodać test podłączonej i wylogowanej sesji, listy modeli, poprawnej odpowiedzi oraz braku uruchomienia narzędzi. Test wygasłej sesji ma zwracać `AUTH_REQUIRED`, bez fallbacku na OpenAI API.
- [ ] **Step 2:** Uruchomić `npx tsx tests/copilotAdapter.test.ts`; oczekiwany brak adaptera.
- [ ] **Step 3:** Zainstalować `@github/copilot-sdk`; korzystać z istniejącej sesji Copilot CLI dla pojedynczego użytkownika Windows. SDK uruchamiać po stronie serwera z `mode: "empty"` oraz bez zarejestrowanych narzędzi i katalogu roboczego aplikacji. Wybór modelu z `client.listModels()`. Odpowiedź generować przez `session.sendAndWait({ prompt })`, sesję zamknąć w `finally`. Sprawdzić miejsce zapisu stanu sesji SDK, aby nie trafił do katalogu OneDrive.

```ts
const client = new CopilotClient({ mode: "empty", useLoggedInUser: true });
await client.start();
const models = await client.listModels();
```

- [ ] **Step 4:** Przy braku zalogowanej sesji pokazać w UI instrukcję jednorazowego `copilot auth login` albo oficjalny OAuth GitHub, jeżeli logowanie CLI nie może być uruchomione bez widocznej konsoli. Nie uruchamiać interaktywnej konsoli automatycznie. Sprawdzić ręcznie na koncie użytkownika dostępne modele i rzeczywistą odpowiedź; nie odczytywać ani nie kopiować plików sesji CLI.
- [ ] **Step 5:** Uruchomić test adaptera, `npm run lint`, `npm run build`.

### Task 5: Wyszukiwanie źródeł i indeks RAG poza wyborem LLM

**Files:** Create `llm/sourceContext.ts`, `tests/llmSources.test.ts`; modify `rag.ts`, `server.ts`, `llm.ts`.

**Interfaces:** `getSourceContext(query, mode): Promise<{ text: string; sources: Source[]; searched: boolean }>`; `RagIndexState = { embedProvider: "local" | "gemini"; modelId: string; dimension: number }`. Generowanie może dostać źródła z RAG lub osobnej usługi wyszukiwania, niezależnie od dostawcy LLM.

- [ ] **Step 1:** Testować brak poświadczeń Gemini, model OpenRouter z lokalnym RAG, zmianę modelu osadzania i brak wyników wyszukiwania. W teście zmiany modelu wynik z dawnego indeksu nie może być użyty.
- [ ] **Step 2:** Uruchomić `npx tsx tests/llmSources.test.ts`; oczekiwany brak `getSourceContext`.
- [ ] **Step 3:** Zastąpić przekazywanie `x-gemini-api-key` do `retrieveRelevantContext` wyborem magazynu po stronie serwera. Zapisać identyfikator modelu i wymiar indeksu przy dokumentach; przy zmianie wymusić ponowne indeksowanie. `getSourceContext` zbiera istniejące wiadomości/RAG i zapisuje, czy wyszukiwanie faktycznie nastąpiło.
- [ ] **Step 4:** W `server.ts` poprawić ścieżki `trends`, `tips`, `news` i `consensus`: tekst źródeł ma wejść do promptu każdego adaptera, a lista źródeł ma pochodzić z odpowiedzi narzędzia lub RAG. `usedGoogleSearch` jest `true` tylko po faktycznym Google Search. Gdy aktualne źródła są wymagane, a wyszukiwanie zawiedzie, zwrócić jawny błąd lub oznaczony tryb offline, bez sugerowania aktualności.
- [ ] **Step 5:** Uruchomić test źródeł, `npm run lint`, `npm test`, `npm run build`.

### Task 6: Ustawienia AI, katalog modeli i migracja przeglądarki

**Files:** Create `src/components/AiProviderSettings.tsx`, `tests/aiSettings.test.ts`; modify `src/App.tsx`, `src/utils/aiHeaders.ts`, `src/components/AnalysisChatModal.tsx`, `src/components/ExpertConsensusWidget.tsx`, `src/components/MarketNews.tsx`.

**Interfaces:** UI pobiera `GET /api/llm/providers`, `GET /api/llm/providers/:id/models`, `GET /api/llm/connections`. `buildAiRequestHeaders()` wysyła tylko `x-llm-provider-id` i `x-llm-model-id`. Wybór przechowuje pod nowymi kluczami `kryptotrends_llm_provider_id` i `kryptotrends_llm_model_id`.

- [ ] **Step 1:** Testować zmianę dostawcy, zniknięcie modelu z katalogu, brak połączenia, etykietę rozliczenia, import starego klucza Gemini i błąd importu. Asercja nagłówków:

```ts
assert.equal(headers.get("x-gemini-api-key"), null);
assert.equal(headers.get("x-llm-provider-id"), "openrouter");
```

- [ ] **Step 2:** Uruchomić `npx tsx tests/aiSettings.test.ts`; oczekiwany brak nowego kontraktu nagłówków.
- [ ] **Step 3:** Wydzielić modal ustawień z `App.tsx` do `AiProviderSettings.tsx`. Pokazać dostawców, stan połączenia, sposób rozliczenia, dynamiczną listę modeli z wyszukiwaniem, test połączenia i kontrolę usunięcia poświadczeń. Niedostępne funkcje modelu oznaczyć przy wyborze; nie wybierać automatycznie płatnego modelu.
- [ ] **Step 4:** Ustawić wynikowy model i dostawcę w nagłówkach wszystkich wywołań AI; poprawić etykiety odpowiedzi w `AnalysisChatModal` i innych miejscach tak, aby pokazywały faktyczny model zamiast stałego napisu „Gemini”. Po udanym imporcie usunąć stary klucz z `localStorage`.
- [ ] **Step 5:** Uruchomić test UI, `npm run lint`, `npm test`, `npm run build`. Ręcznie sprawdzić Ollama, Gemini, niepołączone konto i przełączanie modeli bez przeładowania strony.

### Task 7: Próba Codex SDK dla subskrypcji ChatGPT i odbiór integracji

**Files:** Create `tests/codexSubscriptionProbe.test.ts`, `docs/llm-providers.md`; modify `README.md`, `.env.example_`.

**Interfaces:** Próba wykonuje krótki prompt tekstowy bez narzędzi oraz prompt wymagający JSON przez oficjalny Codex SDK, z istniejącą sesją ChatGPT. Wynik dokumentuje: poprawność, czas, możliwość wyłączenia narzędzi, listę modeli i zgodność z przeznaczeniem produktu. Adapter produkcyjny powstaje tylko po pozytywnym wyniku; w przeciwnym razie ChatGPT pozostaje opisany jako osobny produkt, a modele OpenAI są dostępne przez OpenAI API lub Copilot/OpenRouter.

- [ ] **Step 1:** Sprawdzić aktualne oficjalne API Codex SDK i zrobić test izolowany od katalogu projektu; nie kopiować tokenów ChatGPT do aplikacji.
- [ ] **Step 2:** Uruchomić `npx tsx tests/codexSubscriptionProbe.test.ts` po zalogowaniu użytkownika; zanotować wynik i limit produktu. Jeżeli SDK nie nadaje się do ogólnego monitora rynku, nie dodawać mylącego przycisku „ChatGPT subscription” w UI.
- [ ] **Step 3:** Udokumentować konfigurację każdej integracji, sposób rozliczania, zmienne środowiskowe, import starego klucza, błędy i ograniczenia katalogu modeli. Sprawdzić, czy `README.md` nie obiecuje dostępu do Claude.ai/Google AI/ChatGPT API przez subskrypcję.
- [ ] **Step 4:** Uruchomić `npm run lint`, `npm test`, `npm run build` i ręczne testy połączeń dostępnych na koncie użytkownika. Nie włączać automatycznego obciążenia płatnych API w testach. Potwierdzić, że serwer działa na `127.0.0.1` i nie otwiera widocznego okna PowerShell.

## Handoff

Plan dotyczy jednego systemu integracji LLM, lecz powinien być wykonywany po kolei, ponieważ UI i RAG zależą od kontraktów adapterów. W tym katalogu nie ma `.git`; przed pracą warto utworzyć kopię roboczą lub zainicjować repozytorium dopiero po uzgodnieniu sposobu wersjonowania.

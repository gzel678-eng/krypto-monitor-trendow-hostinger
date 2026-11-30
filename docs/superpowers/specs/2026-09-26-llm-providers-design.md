# Dostawcy i modele LLM w monitorze trendów

Data: 2026-09-26

## Cel i zakres

Użytkownik wybiera dostawcę i model w aplikacji. Aplikacja wykorzystuje istniejące subskrypcje, jeżeli dostawca udostępnia oficjalną integrację, oraz pozwala podłączyć oddzielnie rozliczane API. Lista modeli oznacza modele aktualnie udostępnione danemu kontu i integracji, a nie gwarancję dostępu do całego katalogu dostawcy. UI pokazuje sposób autoryzacji i źródło naliczania użycia przed uruchomieniem modelu.

Obsługiwani dostawcy: Ollama, GitHub Copilot, OpenRouter, Gemini API, Anthropic API i OpenAI API. Dostęp przez subskrypcję ChatGPT do produktu Codex jest osobnym kandydatem: jego przydatność do zadań tej aplikacji i dopuszczalny sposób użycia trzeba potwierdzić w próbie integracyjnej przed dodaniem do produkcyjnego selektora. Nie wolno przedstawiać subskrypcji ChatGPT, Claude.ai ani Google AI jako środków na ich ogólne API.

## Stan obecny i migracja

`llm.ts` udostępnia `generateLlmContent` i `generateLlmChat`, rozróżniając tylko `local | gemini`. `src/utils/aiHeaders.ts` wysyła dostawcę, model lokalny i klucz Gemini w nagłówkach. Klucz jest zapisany w `localStorage`. `src/App.tsx` oferuje dwa tryby. `rag.ts` wybiera osadzanie Gemini lub Ollama. `server.ts` używa Gemini Google Search i przekazuje klucz do RAG w kilku ścieżkach.

Migracja zachowuje działającą konfigurację Ollama i Gemini. Stary klucz Gemini w przeglądarce zostaje przeniesiony do nowego magazynu po świadomej akcji użytkownika w ustawieniach, a następnie usunięty z `localStorage`; aplikacja nie wysyła go już w każdym żądaniu. Nie loguje się wartości sekretów. Ustawienie `LLM_PROVIDER` z pliku środowiska działa jako domyślne tylko do czasu zapisania nowego wyboru.

## Architektura

Serwer ma rejestr adapterów `LlmAdapter` z operacjami `listModels`, `checkConnection`, `generateText` i `generateChat`. Żądanie wybiera identyfikator dostawcy i identyfikator modelu; serwer sprawdza oba względem katalogu i uprawnień konta. Adaptery normalizują wynik do tekstu, źródeł, identyfikatora modelu, informacji o zużyciu oraz flag wykonanych funkcji. Wspólne prompty i walidacja wyjścia JSON pozostają ponad adapterami. Każdy dostawca ma własne ograniczenia czasu, obsługę 429 i błędów autoryzacji; brak połączenia nie powoduje cichego przełączenia na innego dostawcę ani na kosztowny model.

Katalog modeli jest pobierany z oficjalnych metod dostawcy, jeśli istnieją, i cache'owany przez krótki czas. UI pokazuje tylko modele dostępne dla aktualnego połączenia. Dla dostawców bez pełnego endpointu katalogowego można stosować jawnie oznaczoną listę wspieranych modeli, aktualizowaną w kodzie. Zmiana dostawcy czyści nieprawidłowy wybór modelu. Model znikający z katalogu zwraca czytelny błąd i wymaga ponownego wyboru.

## Połączenia i rozliczanie

| Dostawca | Połączenie | Źródło limitów i opłat |
| --- | --- | --- |
| Ollama | Lokalny endpoint | Zasoby komputera |
| GitHub Copilot | Oficjalny Copilot SDK; dla jednej lokalnej instalacji ponowne użycie zalogowanej sesji Copilot CLI, a w dalszej kolejności OAuth GitHub | Uprawnienia i limity konta Copilot |
| OpenRouter | OAuth PKCE, które wydaje klucz użytkownika; alternatywnie ręczny klucz | Konto OpenRouter |
| Gemini API | Istniejący klucz projektu; ewentualnie oficjalny OAuth projektu Google Cloud | Limit i rozliczenie Gemini API |
| Anthropic API | Klucz Claude Console | Oddzielne API Anthropic |
| OpenAI API | Klucz OpenAI Platform | Oddzielne OpenAI API |

Copilot SDK używa osobnego procesu Copilot CLI. Aplikacja nie daje mu dostępu do plików projektu ani narzędzi powłoki podczas zwykłego generowania analiz rynku. Przed wdrożeniem trzeba sprawdzić, że SDK zwraca odpowiedź w wymaganym formacie i umożliwia listę modeli dla bieżącego konta. Opcja „Połącz Copilot” może wymagać jednorazowego logowania w przeglądarce.

Poświadczenia API i tokeny OAuth są przechowywane po stronie lokalnego serwera, poza katalogiem OneDrive i bazą projektu, w magazynie chronionym przez konto Windows. W przeglądarce pozostaje tylko identyfikator połączenia i wybrany model. Endpointy konfiguracji nigdy nie zwracają sekretów. Serwer nasłuchuje wyłącznie na `127.0.0.1`; operacje połączenia i usunięcia poświadczeń wymagają kontroli `Origin` i ochrony przed CSRF. Migracja musi działać bez kopiowania sekretów do logów ani adresów URL.

## Funkcje zależne od modelu

Możliwości modelu są metadanymi: zwykły czat, wymuszanie JSON, wyszukiwanie w sieci, cytowanie źródeł, obsługa kontekstu i szacunkowa jednostka rozliczenia. Funkcja niedostępna u wybranego modelu jest wskazana w UI i obsłużona jawnie przez aplikację. Wymagane JSON jest walidowane po odpowiedzi, z ograniczonym ponowieniem naprawczym lub błędem zgodnym z kontraktem funkcji.

Wyszukiwanie najnowszych wiadomości zostaje wydzielone z Gemini Google Search. Funkcje rynkowe wymagające aktualnych źródeł dostają najpierw zweryfikowany kontekst ze źródła wyszukiwania lub RAG, a dopiero potem wysyłają go do dowolnego modelu tekstowego. Adapter Gemini może zachować Google Search jako opcjonalny wariant, ale wybór innego modelu nie może sugerować, że wykonał wyszukiwanie, jeśli go nie wykonał. Osadzanie dokumentów RAG jest konfigurowane oddzielnie od modelu generującego; zmiana silnika osadzania wymaga ponownego indeksowania, a nie porównywania wektorów różnych modeli.

## Interfejs i kontrakt HTTP

Ustawienia pokazują listę dostawców z etykietą `subskrypcja`, `API rozliczane osobno` albo `lokalny`, stan połączenia, wybór modelu, dostępne funkcje i przycisk testu. Dla połączeń płatnych użytkownik widzi informację o naliczaniu przed pierwszym użyciem. Lista modeli ma wyszukiwanie; bez ręcznej listy wpisanej w UI. Wybrany dostawca i model są zapisywane lokalnie, ale nie poświadczenia.

Nowe endpointy: `GET /api/llm/providers`, `GET /api/llm/providers/:id/models`, `GET /api/llm/connections`, `POST /api/llm/connections/:id/test`, `POST /api/llm/connections/:id/disconnect` oraz endpointy połączenia zależne od dostawcy. Żądania generowania przekazują `providerId` i `modelId`; nie przekazują klucza w nagłówku. Odpowiedź generowania zawiera `providerId`, `modelId`, `sources`, `capabilitiesUsed` i dostępne dane o zużyciu. Błędy mają stabilne kody `AUTH_REQUIRED`, `MODEL_UNAVAILABLE`, `QUOTA_EXCEEDED`, `RATE_LIMITED`, `PROVIDER_UNAVAILABLE`, `UNSUPPORTED_CAPABILITY` i `INVALID_OUTPUT`, bez danych tajnych.

## Testy i kryteria odbioru

Testy adapterów z podstawionym transportem pokrywają wybór i zmianę modelu, format JSON, błędy 401/403/429, timeout, brak źródeł i brak automatycznego przełączania na płatny model. Test integracyjny każdego połączenia sprawdza realną listę modeli i krótką odpowiedź po zalogowaniu przez użytkownika, bez zapisywania sekretów w repozytorium. Testy UI sprawdzają, że brak połączenia nie pozwala użyć modelu i że etykieta rozliczenia odpowiada wybranemu dostawcy.

Odbiór wymaga: działającej Ollama i dotychczasowej Gemini; połączenia Copilot i OpenRouter; dostępu do modeli udostępnionych przez skonfigurowane konta/API; poprawnego działania czatu oraz analiz wymagających JSON; jawnej informacji o braku wyszukiwania; usunięcia klucza Gemini z nagłówków i `localStorage`; braku widocznego okna PowerShell przy pracy serwera w tle.

## Ograniczenia

Subskrypcje Claude.ai, Google AI i ChatGPT nie są tożsame z ich API. Dostępność modeli zmienia się wraz z planem, regionem i polityką dostawcy. Copilot SDK i przepływy OAuth wymagają sprawdzenia na koncie użytkownika. Dodatkowych kosztów API nie można obiecać wyeliminować; aplikacja ma je wyraźnie oznaczać.

## Źródła

- [GitHub: OAuth dla Copilot SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/setup/github-oauth)
- [GitHub: uwierzytelnianie Copilot SDK](https://docs.github.com/en/copilot/how-tos/copilot-sdk/auth/authenticate)
- [OpenRouter: OAuth PKCE](https://openrouter.ai/docs/guides/overview/auth/oauth)
- [Google: Gemini API OAuth](https://ai.google.dev/gemini-api/docs/oauth) i [rozliczanie](https://ai.google.dev/gemini-api/docs/billing)
- [Anthropic: oddzielne rozliczanie Claude.ai i API](https://support.anthropic.com/en/articles/9876003-i-subscribe-to-a-paid-claude-ai-plan-why-do-i-have-to-pay-separately-for-api-usage-on-console)
- [OpenAI: oddzielne rozliczanie ChatGPT i API](https://help.openai.com/en/articles/9039756)
- [OpenAI: Codex SDK](https://developers.openai.com/codex/sdk)

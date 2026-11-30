# Połączenia LLM

W **Ustawieniach AI** wybierz dostawcę, połącz konto lub zapisz klucz API, odśwież listę modeli i wybierz model. Lista pochodzi z dostępnych dla konta katalogów dostawców; nie każdy model z katalogu musi obsługiwać generowanie tekstu w tej aplikacji.

| Dostawca | Połączenie | Rozliczenie |
| --- | --- | --- |
| Ollama | Uruchom `ollama serve` i pobierz model | Lokalny komputer |
| GitHub Copilot | Zaloguj się przez `copilot auth login`, potem sprawdź listę modeli w aplikacji | Limit konta Copilot |
| ChatGPT (Codex) | Zaloguj się przez `codex login`, potem wybierz model Codex | Limit produktu Codex w planie ChatGPT |
| OpenRouter | Przycisk **Połącz konto OpenRouter** lub klucz API | Konto OpenRouter |
| Gemini API | Klucz w ustawieniach lub `GEMINI_API_KEY` w `.env.local` | Gemini API |
| Anthropic API | Klucz w ustawieniach lub `ANTHROPIC_API_KEY` | Anthropic API |
| OpenAI API | Klucz w ustawieniach lub `OPENAI_API_KEY` | OpenAI API |

Subskrypcje Claude.ai, Google AI i ChatGPT nie obejmują automatycznie użycia ich ogólnych API. Nie wklejaj haseł do kont ani ciasteczek sesji. Klucze zapisane przez aplikację są przechowywane przez Windows Credential Manager poza katalogiem projektu. Klucze w `.env.local` są alternatywą; opcja **Usuń zapisany klucz** nie usuwa wartości ze środowiska.

Wcześniejszy klucz Gemini zapisany w `localStorage` można przenieść przyciskiem w ustawieniach. Import usuwa starą wartość dopiero po udanym zapisie. W zwykłych żądaniach aplikacja wysyła identyfikatory dostawcy i modelu, bez klucza API.

RAG korzysta domyślnie z lokalnego osadzania Ollama. `RAG_EMBED_PROVIDER=gemini` wybiera osadzanie Gemini API i wymaga klucza; po zmianie silnika indeks jest budowany od nowa. Wybór modelu tekstowego nie zmienia silnika RAG.

W analizie wiadomości modele bez własnego wyszukiwania korzystają ze źródeł indeksowanych przez RAG. Jeśli brak aktualnych źródeł, aplikacja zwraca błąd zamiast prezentować wygenerowane tytuły jako fakty.

Połączenie ChatGPT korzysta z Codex SDK i udostępnia modele widoczne w katalogu Codex dla zalogowanego konta. Nie jest to ogólne ChatGPT API. Dostęp do modeli OpenAI przez API działa osobno przez OpenAI API, Copilot lub OpenRouter, zgodnie z wybranym kontem.

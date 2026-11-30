# Krypto Monitor Trendów (Crypto & GPW)

Aplikacja webowa do monitorowania rynku kryptowalut (Binance) oraz wybranych indeksów i spółek GPW (Yahoo Finance). Łączy notowania w czasie rzeczywistym (WebSocket + SSE), interaktywne wykresy świecowe i wskaźnikowe (`lightweight-charts`), portfel inwestycyjny (realny i demo / paper trading), system alertów (cenowych, RSI, EMA) z powiadomieniami Web Push, backtester strategii, symulator DCA oraz analizy AI (Ollama, GitHub Copilot, OpenRouter, Gemini, Anthropic, OpenAI) wspierane lokalnym RAG.

---

## Główne funkcje

- **Ceny na żywo:**
  - Kryptowaluty z **Binance** (WebSocket `@ticker` + fallback REST, SSE stream do przeglądarki).
  - Indeksy (`WIG`, `WIG20`, `mWIG40`, `sWIG80`, `NCIndex`) oraz spółki GPW z **Yahoo Finance** (z automatyczną agregacją świec godzinowych do `1d` / `1wk` / `1mo` dla indeksów GPW).
- **Wykresy i Analiza Techniczna:**
  - Interaktywny wykres główny (`AreaSeries` + wolumen + crosshair z podglądem ceny i daty).
  - Zintegrowany wykres multi-pane w zakładce analizy technicznej: świece OHLCV, wolumen, **EMA 20**, **SMA 50**, **EMA 200**, **Bollinger Bands**, **RSI (14)** oraz **MACD (12, 26, 9)**.
  - Ręczne poziomy wsparcia/oporu (zapamiętywane per symbol w `localStorage`) oraz automatyczne wykrywanie formacji świecowych.
- **Alerty i Powiadomienia:**
  - Alerty **PRICE**, **RSI** i **EMA** (dla krypto i GPW) z historią wyzwoleń.
  - Powiadomienia dźwiękowe, przeglądarkowe oraz **Web Push** (Service Worker + VAPID).
- **Portfel Realny i Demo (Paper Trading):**
  - Rejestr transakcji `BUY` / `SELL` z opłatami, notatkami i tagiem emocji (`CALM`, `FOMO`, `GREED`, `FEAR`, `PANIC`).
  - Interaktywny wykres historii wartości portfela w czasie (z rekonstrukcją historyczną i przeliczaniem `PLN` / `USD`).
- **Narzędzia decyzyjne i AI:**
  - **Backtester** skuteczności alertów cenowych, RSI i EMA (lookahead +1, +5, +10 świec).
  - **Optymalizator DCA** (porównanie klasycznego DCA vs Smart DCA).
  - **Konsensus ekspertów**, **Wiadomości rynkowe** (z lokalnym RAG na bazie RSS Bankier/Parkiet/BiznesRadar), **Dziennik AI** (analiza behawioralna emocji) oraz **Czat AI** kontekstowy dla wykresu.

---

## Instrukcja obsługi

### 1. Nawigacja i przełączanie rynków
- W górnej belce wybierz rynek: **Kryptowaluty** lub **GPW** (indeksy i wybrane spółki).
- Kliknięcie instrumentu na liście po lewej stronie ładuje jego wykres główny, statystyki 24h, formacje świecowe, konsensus oraz panel analizy technicznej.
- Przycisk **Zamroź aktualizacje** pozwala zatrzymać odświeżanie cen na czas spokojnej analizy.

### 2. Zakładki główne
- **Dashboard:** wykres główny wybranego aktywa, wykryte formacje świecowe, konsensus ekspertów, panel analizy technicznej oraz symulator DCA.
- **Wiadomości:** przegląd aktualnych newsów rynkowych i analiz sentymentu.
- **Backtest:** testowanie historycznej skuteczności strategii opartych o cenę, RSI lub EMA na wybranym interwale.
- **Dziennik AI:** analiza psychologiczno-behawioralna na podstawie Twoich transakcji z notatkami i emocjami (wymaga min. 2 wpisów z notatką i emocją).

### 3. Analiza Techniczna
- Wybierz interwał czasowy (`1H`, `24H`, `7D`, `30D`, `6M`, `1Y`, `3Y`, `5Y`).
- Zaznacz interesujące Cię wskaźniki (`EMA 20`, `SMA 50`, `EMA 200`, `BB`, `MACD`) — ustawienia są zapamiętywane automatycznie.
- Możesz dodawać własne poziomy **Wsparcia / Oporu** (zapisywane osobno dla każdego symbolu).
- Kliknij **Generuj analizę AI**, aby otrzymać ustrukturyzowaną ocenę sytuacji rynkowej oraz otworzyć **Czat AI** w kontekście aktualnego wykresu.

### 4. Prawy panel: Portfel, Alerty, DCA i Logi
- **Portfel:** przełączaj się między trybem **Realny** a **Demo (Paper Trading)**. W zakładce *Dodaj* rejestrujesz transakcje, a w *Historia* możesz uruchomić śledzenie wartości portfela w czasie (z automatycznym uzupełnieniem historii).
- **Alerty:** twórz alerty cenowe (`ABOVE` / `BELOW`) lub wskaźnikowe (`RSI`, `EMA`). Wyzwolone alerty trafiają do historii i generują powiadomienia.
- **Powiadomienia (Logi):** podgląd historii wyzwolonych alertów i zdarzeń systemowych oraz włączenie powiadomień Web Push.

### 5. Konfiguracja AI (Ustawienia)
- Kliknij ikonę **Ustawienia AI** w górnym pasku, aby wybrać dostawcę (`Ollama / Local`, `Gemini`, `OpenRouter`, `OpenAI`, `Anthropic`, `GitHub Copilot`, `Codex`) oraz konkretny model.
- Lokalnie klucze API zapisywane są bezpiecznie w magazynie poświadczeń systemu (keyring); w trybie serwerowym (`KRYPTOTRENDS_CREDENTIALS_MODE=environment`) konfiguruje się je przez zmienne środowiskowe.

---

## Wymagania i instalacja lokalna

- **Node.js 20+** i **npm**
- Opcjonalnie: **Ollama** (np. `qwen2.5:14b`, `nomic-embed-text`) lub klucz API wybranego dostawcy AI

```bash
npm install
cp .env.example_ .env.local
```

Uzupełnij `.env.local` (na Windows możesz skopiować `.env.example_` jako `.env.local`). Najważniejsze opcje:

```env
LLM_PROVIDER=local
LOCAL_LLM_BASE_URL=http://127.0.0.1:11434/v1
LOCAL_LLM_MODEL=qwen2.5:14b
LOCAL_LLM_API_KEY=ollama

GEMINI_API_KEY=
GEMINI_MODEL=gemini-2.5-flash

RAG_ENABLED=true
OLLAMA_HOST=http://127.0.0.1:11434
LOCAL_EMBED_MODEL=nomic-embed-text
```

### Uruchamianie lokalne

- **Tryb deweloperski:** `npm run dev` (aplikacja pod `http://localhost:3005`)
- **Build produkcyjny:** `npm run build`
- **Start produkcyjny:** `npm run start`
- **Windows (skrypt pomocniczy):** `run_app.bat`

### Sprawdzanie jakości i testy

```bash
npm run lint   # sprawdzanie typów TypeScript (tsc --noEmit)
npm test       # wszystkie zestawy testów (tests/runAll.ts)
npm run build  # build produkcyjny frontendu (Vite) i serwera (esbuild)
```

---

## Wdrożenie na Hostinger VPS

Szczegółowa instrukcja wdrożenia w kontenerze Docker za proxy Traefik znajduje się w [HOSTINGER.md](HOSTINGER.md) (oraz w [docs/llm-providers.md](docs/llm-providers.md) dla konfiguracji dostawców AI).

---

## Dane i backup

Baza SQLite zapisywana jest w `db.sqlite` (lokalnie) lub `/data/db.sqlite` (w kontenerze Docker, w trybie WAL). Przed większymi zmianami wykonaj kopię zapasową:

```powershell
Copy-Item .\db.sqlite .\db.sqlite.backup
```

## Uwagi

- Ceny, wskaźniki i analizy AI mają charakter wyłącznie informacyjny i edukacyjny — nie stanowią rekomendacji inwestycyjnej.
- Gdy zewnętrzne API (Binance / Yahoo Finance) jest chwilowo niedostępne, aplikacja może wyświetlać dane fallbackowe oznaczone jako symulowane.

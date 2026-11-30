# Podsumowanie: OpenRouter na Hostingerze

**Data:** 8 października 2026 r.  
**Aplikacja:** KryptoTrends  
**Adres:** https://kryptotrends.srv1994145.hstgr.cloud/  
**Projekt VPS:** `/docker/kryptotrends`  
**Kontener:** `kryptotrends-app-1`

## Przyczyna problemu

Klucz OpenRouter nie był wczytywany w kontenerze z trzech powodów:

1. Aplikacja próbowała odczytać klucz z `@napi-rs/keyring` przed sprawdzeniem zmiennej środowiskowej. W kontenerze Linuksowym keyring zwracał `PermissionDenied`.
2. Pliki Docker Compose nie przekazywały `OPENROUTER_API_KEY` do kontenera.
3. W środowisku VPS nie było ustawionej zmiennej `OPENROUTER_API_KEY`.

## Wdrożone zmiany

- `llm/providerCatalog.ts` sprawdza teraz zmienną środowiskową przed keyringiem. Przy `KRYPTOTRENDS_CREDENTIALS_MODE=environment` pomija keyring.
- `docker-compose.yml` i `docker-compose.hostinger.yml` przekazują `KRYPTOTRENDS_CREDENTIALS_MODE` oraz `OPENROUTER_API_KEY` do kontenera.
- `server.ts` zwraca tryb obsługi poświadczeń. W trybie środowiskowym zapisywanie lub usuwanie kluczy przez API jest blokowane; klucz ma być zarządzany po stronie serwera.
- `src/components/AiProviderSettings.tsx` ukrywa pola do wpisywania klucza w trybie środowiskowym i informuje o braku konfiguracji po stronie VPS.
- `HOSTINGER.md` opisuje konfigurację sekretów i wdrożenie.

Zmiany wypchnięto do prywatnego repozytorium `gzel678-eng/krypto-monitor-trendow-hostinger`; VPS pobrał je do gałęzi `main` (rewizja `fb938d0`).

## Konfiguracja sekretu na VPS

W pliku `/docker/kryptotrends/.env` ustawiono:

```dotenv
KRYPTOTRENDS_CREDENTIALS_MODE=environment
```

Plik `.env` ma uprawnienia `600` i nie jest przechowywany w repozytorium.

Na VPS przygotowano pomocniczy skrypt `/docker/kryptotrends/set-openrouter-key.sh` z uprawnieniami `700`. Skrypt:

- przyjmuje klucz w ukrytym promptcie terminala;
- aktualizuje lub dopisuje `OPENROUTER_API_KEY` w `.env`;
- zapisuje zmianę atomowo i utrzymuje uprawnienia `.env` jako `600`;
- odtwarza kontener przez `docker compose -p kryptotrends up -d`;
- wypisuje wyłącznie tryb poświadczeń i informację logiczną, czy klucz jest skonfigurowany.

> **Sekretów nie zapisano w tym podsumowaniu.** Nie umieszczaj wartości klucza ani haseł w Git, logach lub czacie.

## Weryfikacja

- `npm run build` zakończył się powodzeniem.
- Obraz Docker został przebudowany; kontener `kryptotrends-app-1` uruchomił się.
- Po dodaniu klucza skrypt zwrócił `credentialMode: environment` oraz `openrouterConfigured: true`.
- Żądanie z VPS do `/api/llm/providers/openrouter/models` zwróciło **HTTP 200**, `success: true` i **467 modeli**. Oznacza to, że klucz jest przekazywany i akceptowany przez endpoint listy modeli OpenRouter.
- Nie wykonywano wywołania generującego odpowiedź modelu; weryfikacja nie uruchamiała płatnej inferencji.
- Podczas odświeżenia strony Microsoft Edge pokazał `ERR_BLOCKED_BY_CLIENT`. To błąd po stronie bieżącej przeglądarki; test endpointu wykonany bezpośrednio z VPS zakończył się powodzeniem.

## Dalsze kroki

Jeśli interfejs nadal nie pokazuje modeli, odśwież stronę lub otwórz aplikację w nowej karcie. W przypadku kolejnej zmiany klucza użyj na VPS:

```bash
cd /docker/kryptotrends
./set-openrouter-key.sh
```

## Zmiana dashboardu: aktualna data i godzina

**Data wdrożenia:** 9 października 2026 r.  
**Plik:** `src/App.tsx`  
**Rewizja GitHub:** `93988ba`

- W stopce dashboardu pole „Ostatnia korelacja API” zastąpiono polem „Aktualna data i godzina”.
- Data i czas są formatowane po polsku (`DD.MM.RRRR HH:MM:SS`) i odświeżają się co sekundę.
- `npm run build` zakończył się powodzeniem. Build wypisał dotychczasowe ostrzeżenie o dużym bundle JavaScript; nie przerwało to budowania.
- Zmiana została pobrana na VPS, obraz Docker przebudowany, a kontener `kryptotrends-app-1` uruchomiony.
- Po wdrożeniu sprawdzono stopkę aplikacji: widoczna była aktualna data i godzina, a sekundy zmieniły się po kolejnym odczycie.

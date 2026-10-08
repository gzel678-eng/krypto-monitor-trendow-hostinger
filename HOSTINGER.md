# Wdrożenie na Hostinger VPS

Projekt działa za istniejącym proxy Traefik. Kontener nasłuchuje na porcie 3005, a baza SQLite trafia do trwałego wolumenu Docker. Interfejs i API wymagają Basic Auth.

## Wymagane zmienne środowiskowe

- `KRYPTOTRENDS_AUTH_USER` i `KRYPTOTRENDS_AUTH_PASSWORD` — własne dane dostępu do aplikacji; ustaw je w konfiguracji Compose na VPS.
- `KRYPTOTRENDS_CREDENTIALS_MODE=environment` — klucze API są pobierane ze zmiennych środowiskowych, bez próby użycia keyringu Windows.
- `OPENROUTER_API_KEY` — opcjonalny klucz OpenRouter.
- `GEMINI_API_KEY` — opcjonalnie, jeśli mają działać funkcje AI przez Gemini.
- `RAG_ENABLED` — domyślnie `false`, bo lokalny Ollama z komputera nie jest dostępny z VPS.

Nie kopiuj na serwer plików `.env.local`, `db.sqlite`, plików kopii zapasowych ani pliku z danymi logowania do Hostinger.

## Uruchomienie

1. Skopiuj kod projektu i pliki `Dockerfile` oraz `docker-compose.hostinger.yml` na VPS.
2. Ustaw zmienne w pliku `.env` na VPS i ogranicz jego dostęp (`chmod 600 .env`). Nie zapisuj tego pliku w Git.
3. Dla OpenRouter dodaj `KRYPTOTRENDS_CREDENTIALS_MODE=environment` oraz `OPENROUTER_API_KEY=...` do `.env`.
4. Uruchom `docker compose -f docker-compose.hostinger.yml up -d --build`.
5. Sprawdź logi kontenera i otwórz adres projektu podany przez Hostinger.

Projekt używa istniejącej sieci `traefik-proxy`; nie zajmuje osobno portów 80 ani 443.

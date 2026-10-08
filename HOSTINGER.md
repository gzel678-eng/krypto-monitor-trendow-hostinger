# Wdrożenie na Hostinger VPS

Projekt działa za istniejącym proxy Traefik. Kontener nasłuchuje na porcie 3005, a baza SQLite trafia do trwałego wolumenu Docker. Interfejs i API wymagają Basic Auth.

## Wymagane zmienne środowiskowe

- `KRYPTOTRENDS_AUTH_USER` i `KRYPTOTRENDS_AUTH_PASSWORD` — własne dane dostępu do aplikacji; ustaw je w konfiguracji Compose na VPS.
- `GEMINI_API_KEY` — opcjonalnie, jeśli mają działać funkcje AI przez Gemini.
- `RAG_ENABLED` — domyślnie `false`, bo lokalny Ollama z komputera nie jest dostępny z VPS.

Nie kopiuj na serwer plików `.env.local`, `db.sqlite`, plików kopii zapasowych ani pliku z danymi logowania do Hostinger.

## Uruchomienie

1. Skopiuj kod projektu i pliki `Dockerfile` oraz `docker-compose.hostinger.yml` na VPS.
2. W katalogu projektu ustaw wymagane zmienne dla Docker Compose.
3. Uruchom `docker compose -f docker-compose.hostinger.yml up -d --build`.
4. Sprawdź logi kontenera i otwórz adres projektu podany przez Hostinger.

Projekt używa istniejącej sieci `traefik-proxy`; nie zajmuje osobno portów 80 ani 443.

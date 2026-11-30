@echo off
title Uruchamianie Krypto-monitor-trendow
echo ========================================================
echo Uruchamianie aplikacji Krypto-monitor-trendow
echo ========================================================
echo.

cd /d "%~dp0"

:: Sprawdzenie obecnosci folderu node_modules
if not exist node_modules (
    echo [INFO] Brak folderu node_modules. Instalacja zaleznosci...
    call npm install
    if %errorlevel% neq 0 (
        echo [BLĄD] Instalacja zalezności nie powiodla sie.
        pause
        exit /b %errorlevel%
    )
)

echo Wybierz tryb uruchomienia:
echo [1] Tryb Produkcyjny (Zalecany - szybki i stabilny)
echo [2] Tryb Deweloperski (Dla modyfikacji i testów)
echo.
set /p wybor="Wybierz opcje [1-2, domyslnie 1]: "

if "%wybor%"=="2" (
    echo [INFO] Uruchamianie w trybie deweloperskim...
    echo [INFO] Otwieranie przeglądarki pod adresem http://localhost:3005...
    start "" cmd /c "timeout /t 2 >nul & start http://localhost:3005"
    call npm run dev
) else (
    if not exist dist (
        echo [INFO] Brak kompilacji produkcyjnej. Budowanie projektu...
        call npm run build
    )
    echo [INFO] Uruchamianie w trybie produkcyjnym...
    echo [INFO] Otwieranie przeglądarki pod adresem http://localhost:3005...
    start "" cmd /c "timeout /t 2 >nul & start http://localhost:3005"
    call npm run start
)

pause

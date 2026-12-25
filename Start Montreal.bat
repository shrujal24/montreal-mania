@echo off
rem Starts Montreal: builds it if needed, serves it to this computer only, and opens the browser. Close this window to stop.
title Montreal Mania
cd /d "%~dp0"
set "TEMP=%~dp0.cache\tmp"
set "TMP=%~dp0.cache\tmp"
set "BUN_INSTALL_CACHE_DIR=%~dp0.cache\bun"
set "BUN_RUNTIME_TRANSPILER_CACHE_PATH=%~dp0.cache\bun-transpiled"
if not exist ".cache\tmp" mkdir ".cache\tmp"
set "PORT=3514"
set "BUN=%~dp0.tools\bun\bun.exe"
if not exist "%BUN%" set "BUN=bun"
curl -s -o nul "http://localhost:%PORT%/" && goto open
if not exist "node_modules" "%BUN%" install || goto failed
if not exist "dist\index.html" (
  echo Building the city. This happens once and takes a minute or two.
  "%BUN%" tools\build.ts || goto failed
)
if not defined NOBROWSER start "" /min cmd /c "ping -n 3 127.0.0.1 >nul & start http://localhost:%PORT%/"
echo Montreal Mania is running. Keep this window open while you play, close it to stop.
"%BUN%" server.ts --prod
goto failed
:open
echo Montreal Mania is already running.
if not defined NOBROWSER start "" "http://localhost:%PORT%/"
exit /b 0
:failed
echo.
echo Something went wrong. The lines above say what.
pause

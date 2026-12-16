@echo off
chcp 65001 >nul
setlocal
cd /d "%~dp0.."

set "NODE_EXE="
for /f "delims=" %%i in ('where node 2^>nul') do if not defined NODE_EXE set "NODE_EXE=%%i"
if not defined NODE_EXE if exist "%USERPROFILE%\Programs\node\node.exe" set "NODE_EXE=%USERPROFILE%\Programs\node\node.exe"
if not defined NODE_EXE if exist "%LOCALAPPDATA%\Programs\node\node.exe" set "NODE_EXE=%LOCALAPPDATA%\Programs\node\node.exe"
if not defined NODE_EXE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE_EXE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE_EXE (
  echo Node.js not found. Install Node.js or add it to PATH.
  pause
  exit /b 1
)

if /i "%~1"=="--help" goto help
if /i "%~1"=="-h" goto help
if /i "%~1"=="/?" goto help
if "%~1"=="?" goto help

"%NODE_EXE%" "%~dp0update-engine.js" %*
set "RC=%ERRORLEVEL%"
echo.
if not "%RC%"=="0" echo [!] Failed, code %RC%.
pause
exit /b %RC%

:help
echo.
echo   Engine updater for Bait (llama.cpp)
echo.
echo   update-engine.bat              check and update (same as double click)
echo   update-engine.bat --dry-run    only show what is available
echo   update-engine.bat --tag b12670 update to a specific build
echo   update-engine.bat --help       this help
echo.
echo   Needs Node.js and authorized gh (GitHub CLI).
echo.
pause
exit /b 0
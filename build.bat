@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Bait build

where node >nul 2>nul
if errorlevel 1 (
  if exist "%USERPROFILE%\Programs\node\node.exe" (
    set "NODE=%USERPROFILE%\Programs\node\node.exe"
  ) else (
    echo Node.js not found: install node or add it to PATH.
    echo.
    pause
    exit /b 1
  )
) else (
  set "NODE=node"
)

"%NODE%" "%~dp0tools\build.js" %*
set "RC=%ERRORLEVEL%"
echo.
pause
exit /b %RC%

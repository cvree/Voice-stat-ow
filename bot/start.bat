@echo off
title Voice Stat bot
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Installing it now.
  winget install --exact --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements
  echo.
  echo When that has finished, close this window and open start.bat again.
  pause
  exit /b 1
)
call npm install --omit=dev --no-audit --no-fund --loglevel=error
if errorlevel 1 goto problem
node setup.mjs
if errorlevel 9 goto python
if errorlevel 1 goto problem
node bot.mjs
if errorlevel 1 goto problem
exit /b 0

:python
echo Installing Python 3.13 now.
winget install --exact --id Python.Python.3.13 --accept-source-agreements --accept-package-agreements
echo.
echo When that has finished, close this window and open start.bat again.
pause
exit /b 1

:problem
echo.
echo The bot stopped. The message above says why.
pause
exit /b 1

@echo off
title NEW GEN CITY RP - Discord Moderation Bot
cd /d "%~dp0"

where node >nul 2>nul
if %errorlevel% neq 0 (
    echo [ERROR] Node.js is not installed!
    echo Please install Node.js LTS from: https://nodejs.org/
    echo After installing, close and double-click start.bat again.
    pause
    exit /b 1
)

if not exist "node_modules" (
    echo Installing Discord bot dependencies...
    call npm install
    if %errorlevel% neq 0 (
        echo [ERROR] npm install failed.
        pause
        exit /b 1
    )
)

echo Registering Discord slash commands...
call npm run deploy
if %errorlevel% neq 0 (
    echo [ERROR] Command registration failed. Check your .env file!
    pause
    exit /b 1
)

echo Starting NEW GEN CITY RP Moderation Bot...
node src/index.js
pause

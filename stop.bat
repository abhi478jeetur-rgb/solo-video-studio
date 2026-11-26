@echo off
title Stop Solo Video Studio
cd /d "%~dp0"

echo ===================================================
echo           Stopping Solo Video Studio...
echo ===================================================
echo.

set found=0
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5000" ^| findstr "LISTENING"') do (
    set found=1
    echo [INFO] Stopping process PID %%a on port 5000...
    taskkill /F /PID %%a >nul 2>&1
)

if %found% EQU 1 (
    echo [OK] Solo Video Studio stopped successfully.
) else (
    echo [INFO] Studio is not currently running.
)

timeout /t 2 >nul 2>&1

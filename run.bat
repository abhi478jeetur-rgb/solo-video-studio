@echo off
setlocal enabledelayedexpansion
title Solo Video Studio
cd /d "%~dp0"

echo ===================================================
echo           Starting Solo Video Studio...
echo ===================================================
echo.

:: Check if server is already running on port 5000
netstat -ano | findstr ":5000" | findstr "LISTENING" >nul
if %ERRORLEVEL% EQU 0 (
    echo [OK] Studio server is already active!
    echo [OK] Opening http://127.0.0.1:5000 in browser...
    start http://127.0.0.1:5000
    timeout /t 2 >nul 2>&1
    exit /b
)

:: Start the Flask app using virtual environment Python in background
echo [INFO] Launching Python backend...
start "Solo Video Studio Server" /min "%~dp0venv\Scripts\python.exe" "%~dp0app.py"

echo [INFO] Waiting for server to initialize...
set /a count=0

:WAIT_LOOP
timeout /t 1 /nobreak >nul 2>&1
netstat -ano | findstr ":5000" | findstr "LISTENING" >nul
if %ERRORLEVEL% EQU 0 goto LAUNCH_BROWSER

set /a count+=1
if !count! geq 20 goto TIMEOUT_ERROR
goto WAIT_LOOP

:LAUNCH_BROWSER
echo.
echo ===================================================
echo  [SUCCESS] Solo Video Studio is LIVE!
echo  Desktop PC:  http://127.0.0.1:5000
echo ===================================================
echo.
start http://127.0.0.1:5000
timeout /t 2 >nul 2>&1
exit /b

:TIMEOUT_ERROR
echo.
echo [ERROR] Studio server could not initialize within 20 seconds.
echo Please run: .\venv\Scripts\python.exe app.py to see any error details.
pause
exit /b

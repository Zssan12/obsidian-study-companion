@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
cd /d "%~dp0"

set "PORT_ARG=8842"
set "NO_OPEN_PS="
set "NO_OPEN_PY="
set "STRICT_PS="
set "STRICT_PY="

:parse_args
if "%~1"=="" goto args_done
if /I "%~1"=="--port" (
    if not "%~2"=="" (
        set "PORT_ARG=%~2"
        shift
        shift
        goto parse_args
    )
)
if /I "%~1"=="--no-open" (
    set "NO_OPEN_PS=-NoOpen"
    set "NO_OPEN_PY=--no-open"
    shift
    goto parse_args
)
if /I "%~1"=="--strict-port" (
    set "STRICT_PS=-StrictPort"
    set "STRICT_PY=--strict-port"
    shift
    goto parse_args
)
shift
goto parse_args

:args_done
title Study Companion Web - Portable Server
echo Starting Study Companion Web (zero-install PowerShell server)...

where powershell.exe >nul 2>&1
if %ERRORLEVEL%==0 (
    powershell.exe -NoLogo -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\win-server.ps1" -Port %PORT_ARG% %NO_OPEN_PS% %STRICT_PS%
    if %ERRORLEVEL%==0 goto end_ok
    echo [Fallback] PowerShell server exited with code %ERRORLEVEL%, trying Python/Node fallback...
)

where py >nul 2>&1
if %ERRORLEVEL%==0 (
    py -3 "%~dp0launch.py" --port %PORT_ARG% %NO_OPEN_PY% %STRICT_PY%
    if %ERRORLEVEL%==0 goto end_ok
)

where python >nul 2>&1
if %ERRORLEVEL%==0 (
    python "%~dp0launch.py" --port %PORT_ARG% %NO_OPEN_PY% %STRICT_PY%
    if %ERRORLEVEL%==0 goto end_ok
)

where node >nul 2>&1
if %ERRORLEVEL%==0 (
    node "%~dp0scripts\serve.mjs" --port %PORT_ARG% %NO_OPEN_PY% %STRICT_PY%
    if %ERRORLEVEL%==0 goto end_ok
)

echo.
echo [ERROR] Failed to start local web server.
echo Please right-click Start-Windows.bat and run in Windows Terminal or verify PowerShell / Python 3 is available.
pause
exit /b 1

:end_ok
exit /b 0

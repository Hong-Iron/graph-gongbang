@echo off
chcp 65001 >nul
if exist "%~dp0tools\start.ps1" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0tools\start.ps1"
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%LOCALAPPDATA%\GraphGongbang\tools\start.ps1"
)
if errorlevel 1 pause

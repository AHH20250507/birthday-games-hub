@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
python -X utf8 assistant_windows.py
if errorlevel 1 pause

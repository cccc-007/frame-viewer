@echo off
chcp 65001 >nul
node "%~dp0server.mjs" --open %*
if errorlevel 1 pause

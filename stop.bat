@echo off
setlocal
set "VIEWER_PATH=%~dp0server.mjs"
powershell.exe -NoProfile -Command "$script = [regex]::Escape($env:VIEWER_PATH); $pattern = '^[^\r\n]*?\s+\x22?' + $script + '\x22?(?:\s+--open)?(?:\s+--port(?:=|\s+)\d+)?\s*$'; $viewers = Get-CimInstance -ClassName Win32_Process -Filter 'Name = ''node.exe''' -ErrorAction Stop | Where-Object { $_.CommandLine -match $pattern }; foreach ($viewer in $viewers) { Stop-Process -Id $viewer.ProcessId -ErrorAction Stop }; Write-Host 'FrameView stopped.'"
if errorlevel 1 pause
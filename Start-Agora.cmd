@echo off
setlocal
echo Agora control panel    http://127.0.0.1:4317/
echo If the service is already running, open the address above.
node "%~dp0Agora-Control.cjs"
if errorlevel 1 pause

@echo off
cd /d "%~dp0"
if not exist "node_modules\.winter-temp" mkdir "node_modules\.winter-temp"
set "TEMP=%CD%\node_modules\.winter-temp"
set "TMP=%TEMP%"
echo http://127.0.0.1:3027/lab.html
node scripts/winter-lab.mjs
pause

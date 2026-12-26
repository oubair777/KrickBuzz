@echo off
cd /d "%~dp0"
where node >nul 2>&1
if errorlevel 1 (
 echo Install Node.js 24 from https://nodejs.org and reopen this file.
 pause
 exit /b 1
)
if not exist "node_modules\express" (
 call npm install
 if errorlevel 1 goto failed
)
call npm run build
if errorlevel 1 goto failed
call npm start
if errorlevel 1 goto failed
exit /b
:failed
echo Keep this window open to read the error above.
pause

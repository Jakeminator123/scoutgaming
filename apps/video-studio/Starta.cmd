@echo off
chcp 65001 >nul
setlocal EnableExtensions
rem Videostudion med ett dubbelklick (förebild: Palma Lounges scripts/start-local.mjs).
rem 1. Kräver Node 24.x.  2. npm ci om node_modules saknas.  3. npm run media:import om
rem workspace\media\index.json saknas.  4. Nekar om porten 64690 redan används, utan att röra
rem den processen.  5. npm run dev på 127.0.0.1:64690 och öppnar /skapa/scen när sidan svarar
rem (studion ligger under basePath /skapa, som på www.scoutgaming.tech/skapa).
rem Ctrl+C stoppar studion. Inget skickas till Runway eller något annat betalt API.
cd /d "%~dp0"
set "PORT=64690"
set "URL=http://127.0.0.1:%PORT%/skapa/scen"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js saknas. Installera Node 24.x och dubbelklicka igen.
  goto :fail
)
set "NODE_MAJOR="
for /f "tokens=1 delims=v." %%v in ('node -v') do set "NODE_MAJOR=%%v"
if not "%NODE_MAJOR%"=="24" (
  echo Videostudion kräver Node 24.x. Den här datorn har:
  node -v
  goto :fail
)

node -e "const s=require('net').createServer();s.once('error',()=>process.exit(1));s.listen(%PORT%,'127.0.0.1',()=>s.close(()=>process.exit(0)))"
if errorlevel 1 goto :busy

if not exist "node_modules\" (
  echo Installerar beroenden med npm ci ...
  call npm ci
  if errorlevel 1 (
    echo npm ci misslyckades.
    goto :fail
  )
)

if not exist "workspace\media\index.json" (
  echo Importerar media till workspace\media med npm run media:import ...
  call npm run media:import
  if errorlevel 1 echo Importen rapporterade filer som saknas; studion startar ändå och visar vad som saknas.
)

rem Öppnar webbläsaren när /skapa/scen svarar (första sidan kompileras i dev, det kan ta en stund).
start "" /b node -e "(async()=>{for(let i=0;i<360;i++){try{const r=await fetch('%URL%');if(r.status<500){require('child_process').spawn('explorer.exe',['%URL%'],{detached:true,stdio:'ignore'}).unref();return}}catch{}await new Promise(r=>setTimeout(r,500))}})()"

echo Videostudion: %URL%   (Ctrl+C stoppar)
call npm run dev
goto :eof

:busy
echo Porten %PORT% används redan av en annan process. Den lämnas orörd.
for /f "tokens=5" %%p in ('netstat -ano -p tcp ^| findstr /r /c:"127.0.0.1:%PORT% .*LISTENING"') do echo   PID %%p lyssnar på 127.0.0.1:%PORT%.
echo Är det studion som redan körs: öppna %URL%
echo Annars: stäng den processen själv i dess eget fönster och dubbelklicka igen.
goto :fail

:fail
echo.
pause
exit /b 1

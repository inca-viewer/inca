@echo off
rem Builds inca.exe from ahk.ahk. The exe goes in the Inca root, next to settings.ini: double-click it to start Inca.
rem Ahk2Exe lives in inca\app\tools, the icon in inca\data\icons\inca.ico (both found relative to this file).
setlocal
cd /d "%~dp0"
set "ROOT=%~dp0..\.."
set "ICO=%~dp0..\..\data\icons\inca.ico"
if not exist "..\tools\Ahk2Exe.exe" (
  echo Ahk2Exe.exe not found in %~dp0..\tools
  pause
  exit /b 1
)
tasklist /fi "imagename eq inca.exe" 2>nul | find /i "inca.exe" >nul && (
  echo inca.exe is running. Exit it first: tray icon, Exit, or Ctrl+Esc. Then run this again.
  pause
  exit /b 1
)
if exist "%ICO%" (
  "..\tools\Ahk2Exe.exe" /in ahk.ahk /out "%ROOT%\inca.exe" /icon "%ICO%"
) else (
  echo note: %ICO% not found, building with the default icon
  "..\tools\Ahk2Exe.exe" /in ahk.ahk /out "%ROOT%\inca.exe"
)
if not exist "%ROOT%\inca.exe" (
  echo inca.exe was not built
  pause
  exit /b 1
)
echo Built %ROOT%\inca.exe

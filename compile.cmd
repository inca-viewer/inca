@echo off
cd /d "%~dp0"
if exist ahk.exe del ahk.exe
start "" /wait cache\apps\Ahk2Exe.exe /in ahk.ahk /out inca.exe /icon cache\icons\inca.ico
if not exist osk.ahk goto :eof
rem Phase 12: the elevated OSK helper. Built beside the old one so a running copy can be swapped by renaming.
if exist inca-osk.new.exe del inca-osk.new.exe
start "" /wait cache\apps\Ahk2Exe.exe /in osk.ahk /out inca-osk.new.exe /icon cache\icons\inca.ico
if not exist inca-osk.new.exe (
  echo inca-osk.exe could not be built
  goto :eof
)
del inca-osk.old.exe >nul 2>&1
if exist inca-osk.exe ren inca-osk.exe inca-osk.old.exe
ren inca-osk.new.exe inca-osk.exe
del inca-osk.old.exe >nul 2>&1
tasklist /fi "imagename eq inca-osk.exe" 2>nul | find /i "inca-osk.exe" >nul
if not errorlevel 1 echo The old inca-osk.exe is still running. Run osk-setup.cmd as administrator to start the new one.

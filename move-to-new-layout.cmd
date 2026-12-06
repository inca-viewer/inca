@echo off
rem Inca: move an existing install to the new layout (batch 6).
rem   inca\cache\apps  becomes  inca\app\tools   (node, ffmpeg, yt-dlp, Ahk2Exe, ai, python, models ...)
rem   inca\cache       becomes  inca\data        (json, srt, thumbs, posters, voices, speech ...)
rem   logs / node-cmds.txt / ini.ini go to inca\data, old program files go to inca\app\previous-code
rem Run it from the Inca folder. It only MOVES (same-drive rename). Nothing is deleted.
rem It first checks everything and stops having changed nothing if any check fails.
rem Before the first move it writes undo-layout.cmd, which moves everything back.
setlocal EnableExtensions
cd /d "%~dp0"
set "LOG=%~dp0move-log.txt"
set "BAD="
set "FAIL="
call :log "=== move-to-new-layout started in %CD%"

rem ---------- pre-flight: nothing is changed here ----------
if not exist "cache\" call :bad "no cache folder here - copy this file into the Inca folder (the one with cache, fav, inca.vbs) and run it there"
if not exist "cache\apps\" call :bad "no cache\apps folder here"
if exist "app" call :bad "app already exists"
if exist "data" call :bad "data already exists"
if exist "undo-layout.cmd" call :bad "undo-layout.cmd already exists - an earlier run? Send move-log.txt"
for %%F in (node-cmds.txt node-ready.txt ahk-helper.pid elevenLabs_api.txt ini.ini logs) do if exist "cache\%%F" call :bad "cache\%%F exists and would clash with a file that moves to data\%%F"
for %%P in (inca.exe node.exe ahk.exe AutoHotkey.exe AutoHotkeyU64.exe AutoHotkey64.exe Ahk2Exe.exe python.exe) do call :running %%P
for %%F in (cache\shadow cache\apps\node cache\apps\ffmpeg.exe ini.ini server.js lib inca.exe inca.vbs) do if not exist "%%F" call :log "note: %%F not found - skipped, that is fine"
if defined BAD goto :nochange

rem ---------- undo script, written before anything moves ----------
set "UL="
for /f "delims=:" %%N in ('findstr /n /b /c:":::UNDO-SCRIPT:::" "%~f0"') do set "UL=%%N"
if not defined UL call :bad "the undo part of this script is missing"
if defined BAD goto :nochange
more +%UL% "%~f0" > "undo-layout.cmd"
findstr /c:":uback" "undo-layout.cmd" >nul 2>&1
if errorlevel 1 call :bad "undo-layout.cmd could not be written - delete undo-layout.cmd before trying again"
if defined BAD goto :nochange
call :log "wrote undo-layout.cmd"

rem ---------- moves (undo-layout.cmd reverses every one) ----------
call :mv "cache" "data"
if defined FAIL goto :failed
call :md "app"
call :mv "data\apps" "app\tools"
if defined FAIL goto :failed
for %%F in (node-cmds.txt node-ready.txt ahk-helper.pid elevenLabs_api.txt) do call :mv "app\tools\%%F" "data\%%F"
if defined FAIL goto :failed
call :md "data\logs"
for %%F in ("app\tools\*.log") do call :mv "app\tools\%%~nxF" "data\logs\%%~nxF"
if defined FAIL goto :failed
call :md "app\previous-code"
for %%F in (server.js java.js css.css osk.js pitch.js ahk.ahk osk.ahk compile.cmd osk-setup.cmd inca.exe ahk.exe inca-osk.exe inca.cmd inca.vbs README.md lib screens) do call :mv "%%F" "app\previous-code\%%F"
if defined FAIL goto :failed
call :mv "ini.ini" "data\ini.ini"
if defined FAIL goto :failed

call :log "=== done. Next: unzip inca-batch6.zip over this folder, run app\helper\compile.cmd, then start Inca with inca.vbs"
call :log "    The old program files are kept in app\previous-code. undo-layout.cmd puts everything back."
pause
exit /b 0

:failed
call :log "=== STOPPED part way. Run undo-layout.cmd to move back what was moved, then send move-log.txt"
pause
exit /b 1

:nochange
call :log "=== STOPPED before moving anything. Nothing was changed."
pause
exit /b 1

:bad
set "BAD=1"
call :log "CHECK FAILED: %~1"
exit /b 0

:running
tasklist /FI "IMAGENAME eq %~1" /NH 2>nul | find /I "%~1" >nul
if not errorlevel 1 call :bad "%~1 is running - quit Inca with Ctrl+Esc, close it, then run this again"
exit /b 0

:md
if defined FAIL exit /b 1
if exist "%~1\" exit /b 0
mkdir "%~1"
if not exist "%~1\" (
  call :log "STOP: could not create folder %~1"
  set "FAIL=1"
  exit /b 1
)
call :log "made folder %~1"
exit /b 0

:mv
if defined FAIL exit /b 1
if not exist "%~1" (
  call :log "skip, not found: %~1"
  exit /b 0
)
if exist "%~2" (
  call :log "STOP: %~2 already exists, %~1 was not moved"
  set "FAIL=1"
  exit /b 1
)
move "%~1" "%~2" >nul 2>&1
if errorlevel 1 (
  call :log "STOP: could not move %~1 to %~2 - a file may be open"
  set "FAIL=1"
  exit /b 1
)
if not exist "%~2" (
  call :log "STOP: %~2 is missing after the move"
  set "FAIL=1"
  exit /b 1
)
call :log "moved %~1 to %~2"
exit /b 0

:log
echo %~1
>>"%LOG%" echo %date% %time% %~1
exit /b 0

rem Everything below the next line is copied into undo-layout.cmd.
:::UNDO-SCRIPT:::
@echo off
rem Inca: undo move-to-new-layout.cmd. Moves everything back to the old layout (cache\ in the Inca folder).
rem Only moves. Files the new version added stay where they are (in app\). Nothing is deleted.
setlocal EnableExtensions
cd /d "%~dp0"
set "LOG=%~dp0move-log.txt"
echo This puts Inca back in the old layout. Quit Inca first (Ctrl+Esc).
pause
call :ulog "=== undo-layout started in %CD%"
call :upre inca.vbs
call :upre README.md
call :uback "data\ini.ini" "ini.ini"
for %%F in (server.js java.js css.css osk.js pitch.js ahk.ahk osk.ahk compile.cmd osk-setup.cmd inca.exe ahk.exe inca-osk.exe inca.cmd inca.vbs README.md lib screens) do call :uback "app\previous-code\%%F" "%%F"
rd "app\previous-code" 2>nul
for %%F in ("data\logs\*.log") do call :uback "data\logs\%%~nxF" "app\tools\%%~nxF"
rd "data\logs" 2>nul
for %%F in (node-cmds.txt node-ready.txt ahk-helper.pid elevenLabs_api.txt) do call :uback "data\%%F" "app\tools\%%F"
call :uback "app\tools" "data\apps"
call :uback "data" "cache"
call :ulog "=== undo finished. The new program files are still in app\ - the old layout does not use them."
pause
exit /b 0

:upre
if exist "app\previous-code\%~1" if exist "%~1" call :uback "%~1" "app\%~1.new"
exit /b 0

:uback
if not exist "%~1" exit /b 0
if exist "%~2" (
  call :ulog "SKIPPED %~1 - %~2 already exists"
  exit /b 0
)
move "%~1" "%~2" >nul 2>&1
if errorlevel 1 (
  call :ulog "FAILED to move %~1 back to %~2 - a file may be open"
  exit /b 0
)
call :ulog "moved back %~1 to %~2"
exit /b 0

:ulog
echo %~1
>>"%LOG%" echo %date% %time% %~1
exit /b 0

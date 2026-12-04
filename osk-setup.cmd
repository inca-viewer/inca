@echo off
rem Inca OSK helper - run ONCE as administrator (right-click, Run as administrator).
rem It creates the scheduled task "Inca OSK": inca-osk.exe starts elevated at every logon (and when Inca starts)
rem without a UAC prompt, so inca.exe itself no longer has to run as administrator.
rem   osk-setup.cmd remove   deletes the task again.
setlocal
cd /d "%~dp0"
net session >nul 2>&1
if errorlevel 1 (
  echo This must run as administrator: right-click osk-setup.cmd and choose Run as administrator.
  pause
  exit /b 1
)
if /i "%~1"=="remove" goto remove
if not exist "%~dp0inca-osk.exe" (
  echo inca-osk.exe was not found here. Run compile.cmd first.
  pause
  exit /b 1
)
taskkill /f /im inca-osk.exe >nul 2>&1
schtasks /create /tn "Inca OSK" /tr "\"%~dp0inca-osk.exe\"" /sc onlogon /rl highest /f
if errorlevel 1 (
  echo The scheduled task could not be created.
  pause
  exit /b 1
)
rem no 3 day limit, and keep running on battery
powershell -NoProfile -Command "$t = Get-ScheduledTask -TaskName 'Inca OSK'; $s = $t.Settings; $s.DisallowStartIfOnBatteries = $false; $s.StopIfGoingOnBatteries = $false; $s.ExecutionTimeLimit = 'PT0S'; Set-ScheduledTask -TaskName 'Inca OSK' -Settings $s | Out-Null"
schtasks /run /tn "Inca OSK"
echo.
echo Done. The OSK helper is running. You can untick Run as administrator on inca.exe now.
pause
exit /b 0

:remove
schtasks /end /tn "Inca OSK" >nul 2>&1
taskkill /f /im inca-osk.exe >nul 2>&1
schtasks /delete /tn "Inca OSK" /f
pause
exit /b 0

@echo off
rem Builds inca.exe here (inca\app\helper) from ahk.ahk. Ahk2Exe lives in inca\app\tools, the icon in inca\data\icons.
cd /d "%~dp0"
if exist ahk.exe del ahk.exe
"..\tools\Ahk2Exe.exe" /in ahk.ahk /out inca.exe /icon "..\..\data\icons\inca.ico"

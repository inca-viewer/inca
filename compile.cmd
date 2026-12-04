@echo off
cd /d "%~dp0"
if exist ahk.exe del ahk.exe
cache\apps\Ahk2Exe.exe /in ahk.ahk /out inca.exe /icon cache\icons\inca.ico

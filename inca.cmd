@echo off
cd /d "%~dp0"
wscript.exe //nologo "%~dp0inca.vbs" %*

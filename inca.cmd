@echo off
setlocal
cd /d "%~dp0"
set "NODE=%~dp0cache\apps\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" "%~dp0server.js" --launch %*

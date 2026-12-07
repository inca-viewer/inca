@echo off
rem Batch 14: run once to turn the old fav and music playlists into standard m3u, then delete this file and convert-playlists.js
cd /d "%~dp0"
set "NODE=app\tools\node\node.exe"
if not exist "%NODE%" set "NODE=node"
"%NODE%" convert-playlists.js
pause

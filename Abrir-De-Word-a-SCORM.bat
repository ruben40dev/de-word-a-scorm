@echo off
cd /d "%~dp0"
echo Iniciando De Word a SCORM en modo local (100%% offline)...
start "" "http://127.0.0.1:5179/"
call ".\node_modules\.bin\vite.cmd" preview --port 5179 --host 127.0.0.1

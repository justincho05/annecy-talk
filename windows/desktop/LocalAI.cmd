@echo off
setlocal
title Annecy Talk Local AI
cd /d "%~dp0"
"..\node.exe" "install-model.cjs"
pause

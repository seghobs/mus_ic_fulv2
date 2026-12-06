@echo off
setlocal
attrib -h "%~f0" >nul 2>&1
title Musicful AI Studio
cd /d "%~dp0"
cls
python calistir.py
if errorlevel 1 pause

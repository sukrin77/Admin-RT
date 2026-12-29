@echo off
title SiWarga RT/RW - Server Lokal
start "" http://localhost:8090/
powershell -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port 8090

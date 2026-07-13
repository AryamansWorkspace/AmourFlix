@echo off
REM ============================================================
REM  AmourFlix Creator Studio launcher
REM  Double-click to open AmourFlix as a real local editor.
REM  It starts the small local server (direct file saving, no
REM  browser permission prompts) and opens HOME in your browser,
REM  served FROM that server (http://localhost:4321). Tap your
REM  profile 7x on Home to enter Creator Studio in Live mode.
REM  Close this window (or Ctrl+C) to stop.
REM ============================================================
cd /d "%~dp0"

REM Open HOME served by the studio server (NOT the file:// copy).
REM Serving Home and Creator Studio from the same http origin is what
REM lets Creator Studio automatically detect the server and go Live.
start "" "http://localhost:4321/home.html"

REM Run the server in this window so its address / logs stay visible.
node scripts\creator-studio-server.js

REM If node exited immediately (e.g. not installed), keep the window
REM open so the message is readable.
if errorlevel 1 pause

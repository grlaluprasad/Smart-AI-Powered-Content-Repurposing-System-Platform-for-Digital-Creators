@echo off
title Launch Repurpose AI Studio
echo ===================================================
echo Launching Repurpose AI Platform (Backend + Frontend)
echo ===================================================

echo [1/2] Starting Backend API on port 8000...
start "Repurpose AI Backend" cmd /k "cd /d %~dp0backend && .venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000"

timeout /t 3 /nobreak >nul

echo [2/2] Starting Frontend UI on port 3000...
start "Repurpose AI Frontend" cmd /k "cd /d %~dp0 && npm --prefix frontend run dev"

echo.
echo ===================================================
echo Applications launched successfully!
echo   Frontend Web App: http://localhost:3000
echo   Backend API Docs: http://localhost:8000/api/docs
echo   Health Check:     http://localhost:8000/health
echo ===================================================


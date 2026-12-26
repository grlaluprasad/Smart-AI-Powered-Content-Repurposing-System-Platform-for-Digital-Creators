# Launch both Backend and Frontend servers
Write-Host "===================================================" -ForegroundColor Cyan
Write-Host "Launching Repurpose AI Platform (Backend + Frontend)" -ForegroundColor Cyan
Write-Host "===================================================" -ForegroundColor Cyan

$root = $PSScriptRoot
if (-not $root) { $root = Get-Location }

Write-Host "`n[1/2] Starting Backend API on http://localhost:8000..." -ForegroundColor Yellow
Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "Set-Location '$root\backend'; .\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000"

Start-Sleep -Seconds 3

Write-Host "[2/2] Starting Frontend UI on http://localhost:3000..." -ForegroundColor Yellow
Start-Process -FilePath "powershell.exe" -ArgumentList "-NoExit", "-Command", "Set-Location '$root'; npm --prefix frontend run dev"

Write-Host "`n===================================================" -ForegroundColor Green
Write-Host "Applications launched successfully!" -ForegroundColor Green
Write-Host "  Frontend Web App: http://localhost:3000" -ForegroundColor White
Write-Host "  Backend API Docs: http://localhost:8000/api/docs" -ForegroundColor White
Write-Host "  Health Check:     http://localhost:8000/health" -ForegroundColor White
Write-Host "===================================================" -ForegroundColor Green


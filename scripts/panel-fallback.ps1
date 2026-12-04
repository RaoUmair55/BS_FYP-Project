<#
.SYNOPSIS
  IntegrityFlow — FYP Panel Defense Local Fallback Launcher.
  Use this if cloud hosting (Render/Vercel) is slow, sleeping, or unreachable during your demo.

.EXAMPLE
  # Standard local fallback (Server on :5000, Dashboard on :5173)
  .\scripts\panel-fallback.ps1

  # Local fallback + temporary HTTPS tunnel for real-phone side-camera demo
  .\scripts\panel-fallback.ps1 -WithTunnel
#>
param(
    [switch]$WithTunnel
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot '..')
$ServerDir = Join-Path $RepoRoot 'server'
$DashboardDir = Join-Path $RepoRoot 'dashboard'
$CandidateEnv = Join-Path $RepoRoot 'candidate-app\.env'

Write-Host "=== IntegrityFlow Panel Fallback Launcher ===" -ForegroundColor Cyan

# Ensure candidate-app/.env points to local server unless tunnel overrides it
if (-not $WithTunnel -and (Test-Path $CandidateEnv)) {
    $envText = Get-Content $CandidateEnv -Raw
    if ($envText -match '(?m)^SERVER_URL=.*$') {
        $envText = $envText -replace '(?m)^SERVER_URL=.*$', 'SERVER_URL=http://localhost:5000'
        Set-Content -Path $CandidateEnv -Value $envText -NoNewline
        Write-Host "[OK] candidate-app/.env SERVER_URL reset to http://localhost:5000" -ForegroundColor Green
    }
}

Write-Host "[1/2] Starting local Backend Server on http://localhost:5000 ..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$ServerDir`"; npm start"

Write-Host "[2/2] Starting local Examiner Dashboard on http://localhost:5173 ..." -ForegroundColor Yellow
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd `"$DashboardDir`"; npm run dev"

if ($WithTunnel) {
    $cloudflared = Join-Path $env:TEMP 'IntegrityFlow-side-camera-tools\cloudflared.exe'
    if (Test-Path $cloudflared) {
        Write-Host "[Tunnel] Starting Cloudflare Quick Tunnel for Side Camera..." -ForegroundColor Yellow
        Start-Process powershell -ArgumentList "-NoExit", "-Command", "& `"$cloudflared`" tunnel --url http://localhost:5000"
        Write-Host "Copy the https://*.trycloudflare.com URL into server/.env (PUBLIC_URL) and candidate-app/.env (SERVER_URL), then restart Server." -ForegroundColor Cyan
    } else {
        Write-Host "[WARN] cloudflared.exe not found at $cloudflared" -ForegroundColor Red
    }
}

Write-Host ""
Write-Host "Fallback ready!" -ForegroundColor Green
Write-Host "  Dashboard : http://localhost:5173"
Write-Host "  Backend   : http://localhost:5000/health"
Write-Host "  Candidate : cd candidate-app/electron && npm start"

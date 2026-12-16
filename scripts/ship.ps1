# Commit everything and push, in one step. Usage: .\scripts\ship.ps1 "What changed"
param([Parameter(Mandatory = $true)][string]$Message)
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)
git add -A
git diff --cached --quiet
if ($LASTEXITCODE -eq 0) { Write-Host 'Nothing to commit.'; exit 0 }
git commit -q -m $Message -m 'Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>'
if ($LASTEXITCODE -ne 0) { throw 'commit failed' }
git push -q
if ($LASTEXITCODE -ne 0) { throw 'push failed' }
git log --oneline -1
Write-Host 'SHIPPED'

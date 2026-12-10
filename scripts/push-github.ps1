# Creates the public GitHub repo bastien509/breachclock (if missing) and pushes main.
# Uses the GitHub login saved by Git Credential Manager. The token is never printed.
$ErrorActionPreference = 'Stop'
Set-Location (Split-Path -Parent $PSScriptRoot)

$cred = "protocol=https`nhost=github.com`n`n" | git credential fill
$token = ($cred | Where-Object { $_ -like 'password=*' }) -replace '^password=', ''
if (-not $token) { throw 'No saved GitHub login found. Sign in when Git asks, then run this again.' }
$h = @{ Authorization = "token $token"; Accept = 'application/vnd.github+json'; 'User-Agent' = 'breachclock-setup' }

$body = @{
  name        = 'breachclock'
  description = 'Every legal clock a security incident starts (GDPR, NIS2, DORA, SEC 8-K, HIPAA), inside the Jira incident. Atlassian Forge app for Codegeist 2026.'
  private     = $false
  has_wiki    = $false
} | ConvertTo-Json
try {
  Invoke-RestMethod -Method Post -Uri 'https://api.github.com/user/repos' -Headers $h -Body $body -ContentType 'application/json' | Out-Null
  Write-Host 'Repo created: https://github.com/bastien509/breachclock'
} catch {
  if ($_.Exception.Response -and [int]$_.Exception.Response.StatusCode -eq 422) { Write-Host 'Repo already exists, continuing.' } else { throw }
}

$topics = @{ names = @('atlassian-forge', 'codegeist', 'jira-service-management', 'incident-response', 'gdpr', 'dora', 'nis2', 'compliance', 'rovo', 'property-based-testing') } | ConvertTo-Json
Invoke-RestMethod -Method Put -Uri 'https://api.github.com/repos/bastien509/breachclock/topics' -Headers $h -Body $topics -ContentType 'application/json' | Out-Null
Write-Host 'Topics set.'
Remove-Variable token, h, cred

if (-not (git remote | Select-String -Quiet '^origin$')) { git remote add origin https://github.com/bastien509/breachclock.git }
git push -u origin main
if ($LASTEXITCODE -ne 0) { throw "git push failed ($LASTEXITCODE)" }
Write-Host 'PUSH DONE'

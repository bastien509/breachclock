# Runs the Forge CLI on the portable Node 24 (Forge CLI 16 needs Node ^22.23.4, ^24.22.1 or >=26.12.1;
# this PC's default Node is 22.13.1). Usage: .\scripts\forge.ps1 <forge arguments>
$node24 = 'C:\Users\admin\ai2pro\tools\node24'
$env:Path = "$node24;$env:Path"
Set-Location (Split-Path -Parent $PSScriptRoot)
& "$node24\forge.cmd" @args
exit $LASTEXITCODE

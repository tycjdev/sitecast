# One-time setup on a new PC. Needs: Git, Node.js 22, Python 3.11+, Unreal Engine 5.9.
#   .\Setup.ps1              everything
#   .\Setup.ps1 -SkipPackage skip the Unreal Shipping build (about 5-15 minutes)
param([string]$EngineDir, [switch]$SkipPackage)
$ErrorActionPreference = 'Stop'
Set-Location $PSScriptRoot
function Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
foreach ($tool in 'git', 'node', 'npm', 'python') { if (!(Get-Command $tool -ErrorAction SilentlyContinue)) { throw "$tool is not installed or not on PATH." } }

Step 'Python environment (IfcOpenShell, xerparser, numpy)'
if (!(Test-Path 'Data\.venv')) { python -m venv Data\.venv }
& Data\.venv\Scripts\python.exe -m pip install --quiet -r Data\requirements.txt

Step "Epic's Pixel Streaming infrastructure (signalling server and browser library)"
$infra = 'Web\ps-infra'
if (!(Test-Path "$infra\SignallingWebServer")) {
    git clone --branch UE5.8 --single-branch https://github.com/EpicGamesExt/PixelStreamingInfrastructure.git $infra
}
Push-Location $infra
npm install --no-audit --no-fund
npm run build:all:cjs
Pop-Location

Step 'Sample plant: generate the IFC models and the P6 schedule, compile the built-in copy'
Push-Location Data
& .\.venv\Scripts\python.exe generate.py
& .\.venv\Scripts\python.exe compile.py --ifc out/plant_revA.ifc --xer out/plant.xer --compare out/plant_revB.ifc
Pop-Location

Step 'Browser app bundle'
node Web\build.cjs

. (Join-Path $PSScriptRoot 'Engine.ps1')
$engine = Find-UnrealEngine $EngineDir
Step "Materials (Unreal Engine: $engine)"
& (Join-Path $engine 'Engine\Binaries\Win64\UnrealEditor-Cmd.exe') "$PSScriptRoot\Game\Sitecast.uproject" -run=pythonscript "-script=$PSScriptRoot\Game\Tools\make_materials.py" -AllowCommandletRendering -unattended -nop4 -nosplash | Out-Null

if (!$SkipPackage) { Step 'Shipping build'; & (Join-Path $PSScriptRoot 'Package.ps1') -EngineDir $engine }
Write-Host "`nDone. Run .\Start.ps1" -ForegroundColor Green

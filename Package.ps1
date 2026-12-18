# Shipping build of the Unreal viewer into Release\
param([string]$EngineDir)
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'Engine.ps1')
$engine = Find-UnrealEngine $EngineDir
$uat = Join-Path $engine 'Engine\Build\BatchFiles\RunUAT.bat'
Write-Host "Unreal Engine: $engine"
& $uat BuildCookRun "-project=$PSScriptRoot\Game\Sitecast.uproject" -nop4 -platform=Win64 -clientconfig=Shipping -build -cook -stage -pak -archive "-archivedirectory=$PSScriptRoot\Release" -unattended -utf8output -AdditionalCookerOptions="-NoSound -NoSplash -NoLiveCoding"
exit $LASTEXITCODE

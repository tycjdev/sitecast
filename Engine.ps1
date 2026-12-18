# Finds an Unreal Engine 5.9 install. Order: -EngineDir argument, UE_ROOT environment variable,
# the Epic Games Launcher's install list, then the usual folders.
function Find-UnrealEngine([string]$EngineDir) {
    $candidates = @()
    if ($EngineDir) { $candidates += $EngineDir }
    if ($env:UE_ROOT) { $candidates += $env:UE_ROOT }
    $dat = Join-Path $env:ProgramData 'Epic\UnrealEngineLauncher\LauncherInstalled.dat'
    if (Test-Path $dat) {
        try { $candidates += (Get-Content $dat -Raw | ConvertFrom-Json).InstallationList | Where-Object { $_.AppName -eq 'UE_5.9' } | ForEach-Object { $_.InstallLocation } } catch {}
    }
    $candidates += @("$env:ProgramFiles\Epic Games\UE_5.9", "$env:USERPROFILE\Epic Games\UE_5.9")
    foreach ($c in $candidates) {
        if ($c -and (Test-Path (Join-Path $c 'Engine\Build\BatchFiles\RunUAT.bat'))) { return (Resolve-Path $c).Path }
    }
    throw 'Unreal Engine 5.9 not found. Pass -EngineDir "C:\path\to\UE_5.9" or set UE_ROOT.'
}

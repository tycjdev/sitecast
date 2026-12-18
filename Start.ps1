# Sitecast 4D launcher: local server on 127.0.0.1, the Unreal viewer streaming into it, then the app window.
# Closing the app window stops everything. -Browser opens a normal browser tab instead; -NoBrowser opens nothing.
param([switch]$NoBrowser, [switch]$Browser)
$ErrorActionPreference = 'Stop'
$exe = Join-Path $PSScriptRoot 'Release\Windows\Sitecast\Binaries\Win64\Sitecast-Win64-Shipping.exe'
$server = Join-Path $PSScriptRoot 'Web\server.cjs'
$projects = Join-Path $PSScriptRoot 'Projects'
$log = Join-Path $PSScriptRoot 'Saved'
$url = 'http://127.0.0.1:8180/'
$edge = @("${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe", "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
New-Item -Path $log, $projects -ItemType Directory -Force | Out-Null
if (!(Test-Path $exe)) { throw 'Run Package.ps1 first.' }

function Open-Window {
    if ($NoBrowser) { return $null }
    if ($Browser -or !$edge) { Start-Process $url; return $null }
    # a chromeless window with its own profile, so it behaves like an app and its process tells us when it closes
    $userData = Join-Path $log 'window-profile'
    return Start-Process -FilePath $edge -PassThru -ArgumentList @("--app=$url", "--user-data-dir=`"$userData`"", '--window-size=1600,960', '--no-first-run', '--disable-features=Translate')
}

# already running: just open another window
if (Get-NetTCPConnection -LocalAddress 127.0.0.1 -LocalPort 8180 -State Listen -ErrorAction SilentlyContinue) { Open-Window | Out-Null; return }

$node = $null; $game = $null
try {
    $env:SITECAST_PROJECTS = $projects
    $node = Start-Process -FilePath 'node.exe' -ArgumentList ('"' + $server + '"') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$log\server.log" -RedirectStandardError "$log\server-errors.log"
    $ready = $false
    for ($n = 0; $n -lt 40 -and !$ready; ++$n) {
        Start-Sleep -Milliseconds 300
        if ($node.HasExited) { throw "Server stopped. See $log\server-errors.log" }
        try { $ready = (Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200 } catch {}
    }
    if (!$ready) { throw 'Local server did not start.' }
    $arguments = "-PixelStreamingURL=ws://127.0.0.1:8888 `"-SitecastProjects=$projects`" -RenderOffscreen -ResX=1920 -ResY=1080 -Unattended -NoSplash -NoSound -NoScreenMessages -NoLiveCoding -NoCrashDialog"
    $game = Start-Process -FilePath $exe -ArgumentList $arguments -WindowStyle Hidden -PassThru
    Write-Host "Sitecast 4D  $url  (server $($node.Id), viewer $($game.Id))"
    $window = Open-Window
    $interactive = -not [Console]::IsInputRedirected
    if ($null -eq $window -and $interactive) { Write-Host 'Press Q to stop.' }
    while (!$game.HasExited -and !$node.HasExited) {
        if ($null -ne $window -and $window.HasExited) { break }
        if ($interactive -and [Console]::KeyAvailable -and [Console]::ReadKey($true).Key -eq 'Q') { break }
        Start-Sleep -Milliseconds 400
    }
} finally {
    foreach ($p in @($game, $node)) { if ($null -ne $p -and !$p.HasExited) { Stop-Process -InputObject $p } }
}

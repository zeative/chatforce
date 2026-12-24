# Installs Chatforce for desktop on Windows, for your user alone (no administrator needed):
#
#   irm https://github.com/zeative/chatforce/releases/latest/download/install.ps1 | iex
#
# It downloads the newest release from GitHub, checks it against the release's checksums and runs the installer. Running it
# again updates or repairs the app; your team, your environments and your sign-ins stay.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue' # the progress bar makes the download many times slower
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12

& {
    $release = if ($env:CHATFORCE_RELEASE) { $env:CHATFORCE_RELEASE } else { 'https://github.com/zeative/chatforce/releases/latest/download' }
    $name = 'Chatforce-windows.exe'
    $work = Join-Path ([IO.Path]::GetTempPath()) "chatforce-$([guid]::NewGuid())"
    New-Item -ItemType Directory $work | Out-Null
    try {
        Write-Host "Downloading $name"
        Invoke-WebRequest -UseBasicParsing "$release/$name" -OutFile "$work\$name"
        Invoke-WebRequest -UseBasicParsing "$release/SHA256SUMS" -OutFile "$work\SHA256SUMS"
        $line = Get-Content "$work\SHA256SUMS" | Where-Object { $_ -match "\s$([regex]::Escape($name))$" }
        $want = ($line -split '\s+')[0]
        $have = (Get-FileHash "$work\$name" -Algorithm SHA256).Hash
        if (-not $want -or $want -ne $have) { throw "$name isn't the file that was released. Nothing was installed." }
        Start-Process -Wait "$work\$name" -ArgumentList '/S'
        $app = Join-Path $env:LOCALAPPDATA 'Chatforce\chatforce.exe'
        if (-not (Test-Path $app)) { throw "The installer didn't finish." }
        Write-Host 'Chatforce is in your Start menu.'
        if (-not $env:CHATFORCE_QUIET) { Start-Process $app }
    } finally {
        Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue
    }
}

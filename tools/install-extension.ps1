param(
    [string]$SourceDir = "",
    [string]$InstallDir = (Join-Path $env:LOCALAPPDATA "DevDrop\Extension")
)

$ErrorActionPreference = "Stop"
$ExtensionId = "lpdpmidbnjljcbbmheeiebjddcjigjbd"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")

# 1. Determine built extension source directory
if (-not $SourceDir) {
    $candidate = Join-Path $RepoRoot "apps\extension\dist"
    if (Test-Path (Join-Path $candidate "manifest.json")) {
        $SourceDir = $candidate
    } elseif (Test-Path (Join-Path $PSScriptRoot "manifest.json")) {
        $SourceDir = $PSScriptRoot
    } else {
        Write-Error "Could not find built extension manifest.json. Run 'npm run build --workspace=@devdrop/extension' first."
        exit 1
    }
}

# 2. Check existing browser mounts so we keep any active folder untouched (never break an existing Load Unpacked)
$mountedPaths = @()
$browserProfiles = @(
    @{ Name = "Chrome"; Path = "$env:LOCALAPPDATA\Google\Chrome\User Data" },
    @{ Name = "Edge";   Path = "$env:LOCALAPPDATA\Microsoft\Edge\User Data" },
    @{ Name = "Brave";  Path = "$env:LOCALAPPDATA\BraveSoftware\Brave-Browser\User Data" }
)

foreach ($browser in $browserProfiles) {
    if (-not (Test-Path $browser.Path)) { continue }
    Get-ChildItem -Path $browser.Path -Filter "Secure Preferences" -Recurse -Depth 2 -ErrorAction SilentlyContinue | ForEach-Object {
        try {
            $json = Get-Content $_.FullName -Raw | ConvertFrom-Json
            $ext = $json.extensions.settings.$ExtensionId
            if ($ext -and $ext.path) {
                $mountedPaths += [PSCustomObject]@{
                    Browser = $browser.Name
                    Profile = $_.Directory.Name
                    Path    = $ext.path
                }
            }
        } catch {}
    }
}

# 3. Ensure permanent directory exists and update files IN-PLACE (never delete root folder)
if (-not (Test-Path $InstallDir)) {
    New-Item -ItemType Directory -Path $InstallDir -Force | Out-Null
}

# Copy updated extension files into InstallDir only if SourceDir differs from InstallDir
if ([System.IO.Path]::GetFullPath($SourceDir) -ne [System.IO.Path]::GetFullPath($InstallDir)) {
    Copy-Item -Path (Join-Path $SourceDir "*") -Destination $InstallDir -Recurse -Force
    Write-Host "Updated extension files in-place at: $InstallDir" -ForegroundColor Green
}

# 4. Register Native Messaging Host
$registerScript = Join-Path $PSScriptRoot "native-host\register.ps1"
if (Test-Path $registerScript) {
    & $registerScript
}

Write-Host ""
if ($mountedPaths.Count -gt 0) {
    Write-Host "DevDrop Extension ($ExtensionId) is ALREADY mounted:" -ForegroundColor Cyan
    foreach ($m in $mountedPaths) {
        Write-Host "  - $($m.Browser) ($($m.Profile)): $($m.Path)"
        if (([System.IO.Path]::GetFullPath($m.Path) -ne [System.IO.Path]::GetFullPath($InstallDir)) -and (Test-Path $m.Path)) {
            if ([System.IO.Path]::GetFullPath($SourceDir) -ne [System.IO.Path]::GetFullPath($m.Path)) {
                Copy-Item -Path (Join-Path $SourceDir "*") -Destination $m.Path -Recurse -Force
                Write-Host "    Synced latest files in-place to existing mount." -ForegroundColor Green
            }
        }
    }
    Write-Host ""
    Write-Host "You do NOT need to click 'Load unpacked' again. Just click the Reload (↻) icon inside the DevDrop popup." -ForegroundColor Green
} else {
    Set-Clipboard -Value $InstallDir
    Write-Host "Extension prepared at permanent folder (copied to clipboard):" -ForegroundColor Yellow
    Write-Host "  $InstallDir" -ForegroundColor White
    Write-Host ""
    Write-Host "Load it ONCE in chrome://extensions -> Developer mode -> Load unpacked -> paste path (Ctrl+V)."
    Write-Host "Future updates run in-place at that exact path, so you will never need to select unpacked again."
}

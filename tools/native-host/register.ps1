$scriptDir = $PSScriptRoot
$jsonPath = Join-Path $scriptDir "com.devdrop.launcher.json"
$batPath = Join-Path $scriptDir "launcher.bat"

# Keep native host manifest pointing to this repo's launcher.bat
if (Test-Path $jsonPath) {
    $manifest = Get-Content $jsonPath -Raw | ConvertFrom-Json
    if ($manifest.path -ne $batPath) {
        $manifest.path = $batPath
        $manifest | ConvertTo-Json -Depth 4 | Set-Content -Path $jsonPath -Encoding UTF8
    }
}

$targets = @(
    "HKCU:\Software\Google\Chrome\NativeMessagingHosts\com.devdrop.launcher",
    "HKCU:\Software\Microsoft\Edge\NativeMessagingHosts\com.devdrop.launcher",
    "HKCU:\Software\BraveSoftware\Brave-Browser\NativeMessagingHosts\com.devdrop.launcher"
)

foreach ($target in $targets) {
    if (-not (Test-Path $target)) {
        New-Item -Path $target -Force | Out-Null
    }
    Set-ItemProperty -Path $target -Name "(Default)" -Value $jsonPath
    Write-Host "Registered Native Messaging Host at: $target"
}
Write-Host "Chrome Native Messaging registered successfully!"

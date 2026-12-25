# Run in a Visual Studio Developer PowerShell for the target architecture.
$ErrorActionPreference = 'Stop'
Get-Command cl.exe, rc.exe -ErrorAction Stop | Out-Null

$architecture = $env:VSCMD_ARG_TGT_ARCH
if (-not $architecture) {
    $architecture = switch ($env:PROCESSOR_ARCHITECTURE) {
        'ARM64' { 'arm64' }
        'AMD64' { 'x64' }
        default { 'x86' }
    }
}
$outputDirectory = if ($env:PETCURSOR_WINDOWS_OUTPUT) {
    [System.IO.Path]::GetFullPath($env:PETCURSOR_WINDOWS_OUTPUT)
} else {
    [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../dist/windows'))
}
$objectDirectory = Join-Path $env:LOCALAPPDATA "PetCursor\build\obj-$architecture"
$resource = Join-Path $objectDirectory 'petcursor.res'
$executable = Join-Path $outputDirectory "PetCursor-$architecture.exe"
New-Item -ItemType Directory -Force -Path $objectDirectory, $outputDirectory | Out-Null

$version = '1.0.3650.58'
$sdk = Join-Path $objectDirectory "webview2-$version"
$native = Join-Path $sdk 'build/native'
$include = Join-Path $native 'include'
$loaderDirectory = Join-Path $native $architecture
if (!(Test-Path (Join-Path $include 'WebView2.h')) -or
    !(Test-Path (Join-Path $loaderDirectory 'WebView2Loader.dll'))) {
    $archive = Join-Path $objectDirectory "webview2-$version.zip"
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -Uri $url -UseBasicParsing -OutFile $archive
    if ((Get-FileHash -Algorithm SHA256 $archive).Hash -ne
        '911a472128c82ac8baa0c486c23342cc9dd6e7dc50d754e676726642ca065c60') {
        throw 'The downloaded Microsoft WebView2 SDK has an unexpected SHA-256.'
    }
    Expand-Archive -Path $archive -DestinationPath $sdk -Force
    Remove-Item $archive
}
Copy-Item (Join-Path $sdk 'LICENSE.txt') (Join-Path $outputDirectory 'WebView2-LICENSE.txt') -Force

Push-Location $PSScriptRoot
try {
    & rc.exe /nologo /c65001 "/i$loaderDirectory" "/fo$resource" petcursor.rc
    if ($LASTEXITCODE -ne 0) { throw "rc.exe ($LASTEXITCODE)" }
} finally {
    Pop-Location
}

$buildArguments = @(
    '/nologo', '/std:c++17', '/EHsc', '/O2', '/W4', '/MT', '/utf-8',
    '/DNOMINMAX', '/DUNICODE', '/D_UNICODE', '/DWIN32_LEAN_AND_MEAN', '/D_WIN32_WINNT=0x0A00', '/DWINVER=0x0A00',
    "/I$include",
    (Join-Path $PSScriptRoot 'main.cpp'), (Join-Path $PSScriptRoot 'system_arrow.cpp'), (Join-Path $PSScriptRoot 'live.cpp'),
    (Join-Path $PSScriptRoot 'settings.cpp'), (Join-Path $PSScriptRoot 'updates.cpp'),
    $resource, "/Fe$executable", '/link', '/SUBSYSTEM:WINDOWS', '/MANIFEST:NO',
    'user32.lib', 'gdi32.lib', 'shell32.lib', 'ole32.lib', 'windowscodecs.lib', 'winmm.lib', 'advapi32.lib',
    'dcomp.lib', 'shlwapi.lib', 'uuid.lib', 'comctl32.lib', 'comdlg32.lib', 'winhttp.lib'
)
Push-Location $objectDirectory
try {
    & cl.exe @buildArguments
    if ($LASTEXITCODE -ne 0) { throw "cl.exe ($LASTEXITCODE)" }
} finally {
    Pop-Location
}

if ($env:PETCURSOR_WINDOWS_SIGNER) {
    & $env:PETCURSOR_WINDOWS_SIGNER $executable
    if ($LASTEXITCODE -ne 0) { throw "Windows signer ($LASTEXITCODE)" }
}

Write-Output $executable

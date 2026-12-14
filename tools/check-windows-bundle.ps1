# Inspect only the NSIS output just built in this disposable job. No install,
# signed-publisher qualification, or general-purpose installer extraction.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:RUNNER_OS -ne 'Windows' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted') {
    throw 'Use an owned, disposable Windows hosted runner'
}
if ($env:NSIS_INPUT_SHA256 -notmatch '^[A-F0-9]{64}$' -or
    (Get-FileHash -LiteralPath 'target/release/git-khronos.exe' -Algorithm SHA256).Hash -ne $env:NSIS_INPUT_SHA256) {
    throw 'Missing or changed pre-bundle executable identity'
}
node --input-type=module -e "
    import { checkWindowsLoaderOutput } from './tools/prepare-rust-notices.mjs';
    import { readFileSync } from 'node:fs';
    import { gunzipSync } from 'node:zlib';
    import assert from 'node:assert/strict';
    const catalog = JSON.parse(gunzipSync(readFileSync('target/package-assets/rust-dependency-notices.json.gz')));
    const loader = checkWindowsLoaderOutput('target/release/build');
    assert.deepEqual(loader, catalog.webview2Loader);
    console.log(loader);"
if ($LASTEXITCODE) { throw 'Could not verify the WebView2 build input' }
$bundles = @(Get-ChildItem -LiteralPath 'target/release/bundle/nsis' -File -Filter '*.exe')
if ($bundles.Count -ne 1) { throw 'Expected exactly one fresh NSIS bundle' }
$bundle = $bundles[0].FullName
$before = (Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash
$expected = [ordered]@{
    'git-khronos.exe' = 'target/release/git-khronos.exe'
    'notices/LICENSE' = 'LICENSE'
    'notices/THIRD_PARTY_NOTICES.md' = 'THIRD_PARTY_NOTICES.md'
    'notices/rust-dependency-notices.json.gz' = 'target/package-assets/rust-dependency-notices.json.gz'
    'notices/frontend-dependency-notices.txt.gz' = 'target/package-assets/frontend-dependency-notices.txt.gz'
}
$payload = Join-Path $env:RUNNER_TEMP ("nsis-" + [guid]::NewGuid())
New-Item -ItemType Directory -Path $payload | Out-Null
& 7z x $bundle "-o$payload" -y
if ($LASTEXITCODE) { throw 'Could not extract the NSIS build' }
$actual = [ordered]@{}
foreach ($item in Get-ChildItem -LiteralPath $payload -Recurse -Force) {
    if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw 'Unexpected link in bundle' }
    if ($item.PSIsContainer) { continue }
    $name = [IO.Path]::GetRelativePath($payload, $item.FullName).Replace('\', '/')
    if ($item.Length -eq 0) { throw "Empty payload: $name" }
    $actual.Add($name, (Get-FileHash -LiteralPath $item.FullName -Algorithm SHA256).Hash)
}
if ((Get-FileHash -LiteralPath $bundle -Algorithm SHA256).Hash -ne $before) {
    throw 'Bundle changed during inspection'
}
$inspection = [ordered]@{
    scope = 'Unsigned Windows packaging rehearsal, not release acceptance'
    source = $env:GITHUB_SHA
    installer = $bundles[0].Name
    sha256 = $before
    applicationInputSha256 = $env:NSIS_INPUT_SHA256
    files = $actual
}
$inspection | ConvertTo-Json -Depth 3
$inputs = [ordered]@{}
foreach ($name in $expected.Keys) {
    $inputs.Add($name, (Get-FileHash -LiteralPath $expected[$name] -Algorithm SHA256).Hash)
}
if ($inputs['git-khronos.exe'] -ne $env:NSIS_INPUT_SHA256) { throw 'Application changed during inspection' }
@{ files = $actual; inputs = $inputs } | ConvertTo-Json -Compress -Depth 3 | node tools/check-windows-bundle.mjs
if ($LASTEXITCODE) { throw 'Could not reconcile NSIS inputs' }

# Only after all payload checks. No executable is included in this receipt.
$inspection['run'] = $env:GITHUB_RUN_ID
$inspection['attempt'] = $env:GITHUB_RUN_ATTEMPT
$inspection['inputs'] = $inputs
$inspection | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath 'inspection.json' -Encoding utf8NoBOM

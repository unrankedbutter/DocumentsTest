<<<<<<< HEAD
param(
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$repoRoot = $PSScriptRoot
$credentialPath = Join-Path $HOME ".herenow\credentials"
$stateDirectory = Join-Path $HOME ".herenow\sites"
$statePath = Join-Path $stateDirectory "documents-test.json"
$baseUrl = "https://here.now"
$client = "copilot-sdk/vscode"

function Get-ContentType {
  param([string]$Path)

  switch ([System.IO.Path]::GetExtension($Path).ToLowerInvariant()) {
    ".css" { return "text/css; charset=utf-8" }
    ".gif" { return "image/gif" }
    ".html" { return "text/html; charset=utf-8" }
    ".ico" { return "image/x-icon" }
    ".jpeg" { return "image/jpeg" }
    ".jpg" { return "image/jpeg" }
    ".js" { return "text/javascript; charset=utf-8" }
    ".json" { return "application/json; charset=utf-8" }
    ".map" { return "application/json; charset=utf-8" }
    ".png" { return "image/png" }
    ".svg" { return "image/svg+xml" }
    ".txt" { return "text/plain; charset=utf-8" }
    ".webp" { return "image/webp" }
    ".woff" { return "font/woff" }
    ".woff2" { return "font/woff2" }
    default { return "application/octet-stream" }
  }
}

$rootFiles = @(
  "index.html",
  "styles.css",
  "app.js",
  "app-pages.js",
  "auth.js",
  "collab.js",
  "friends.js",
  "password-vault.js",
  "config.js",
  "favicon.svg",
  ".herenow\proxy.json"
)

$files = @()
foreach ($relativePath in $rootFiles) {
  $path = Join-Path $repoRoot $relativePath
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required site file is missing: $relativePath"
  }
  $files += Get-Item -LiteralPath $path
}

foreach ($directoryName in @("assets", "games")) {
  $directoryPath = Join-Path $repoRoot $directoryName
  if (-not (Test-Path -LiteralPath $directoryPath -PathType Container)) {
    throw "Required site directory is missing: $directoryName"
  }
  $files += Get-ChildItem -LiteralPath $directoryPath -File -Recurse
}

if ($files.Count -gt 2500) {
  throw "This site has $($files.Count) files; Here.now allows at most 2,500 files per version."
}

$manifest = @()
$filesByPath = @{}
$totalBytes = [long]0
foreach ($file in $files) {
  $relativePath = $file.FullName.Substring($repoRoot.Length).TrimStart([char[]]@("\", "/")).Replace("\", "/")
  $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $manifest += @{
    path = $relativePath
    size = [long]$file.Length
    contentType = Get-ContentType -Path $file.FullName
    hash = $hash
  }
  $filesByPath[$relativePath] = $file
  $totalBytes += [long]$file.Length
}

if ($totalBytes -gt 10GB) {
  throw "This site exceeds Here.now's 10 GB per-version limit."
}

if ($DryRun) {
  Write-Output "Dry run: $($manifest.Count) files, $totalBytes bytes."
  $manifest | ForEach-Object { Write-Output "$($_.path) ($($_.size) bytes)" }
  return
}

if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf)) {
  throw "Here.now API key not found at $credentialPath. Sign in with Here.now first."
}

$apiKey = [System.IO.File]::ReadAllText($credentialPath).Trim()
if ([string]::IsNullOrWhiteSpace($apiKey)) {
  throw "Here.now API key file is empty: $credentialPath"
}

$headers = @{
  Authorization = "Bearer $apiKey"
  "X-HereNow-Client" = $client
}
$requestBody = @{
  files = $manifest
  displayName = "Docs"
  displayDescription = "A local-first document editor with games."
}

$state = $null
if (Test-Path -LiteralPath $statePath -PathType Leaf) {
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
}

if ($state -and $state.slug) {
  $uri = "$baseUrl/api/v1/publish/$([System.Uri]::EscapeDataString([string]$state.slug))"
  if ($state.versionId) {
    $requestBody.baseVersionId = [string]$state.versionId
  }
  $publish = Invoke-RestMethod -Uri $uri -Method Put -Headers $headers -ContentType "application/json" -Body ($requestBody | ConvertTo-Json -Depth 12 -Compress)
} else {
  $uri = "$baseUrl/api/v1/publish"
  $publish = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -ContentType "application/json" -Body ($requestBody | ConvertTo-Json -Depth 12 -Compress)
}

if (-not $publish.slug -or -not $publish.upload.versionId -or -not $publish.upload.finalizeUrl) {
  throw "Here.now did not return the required upload details."
}

if (-not $state) {
  New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
  $state = [pscustomobject]@{
    slug = [string]$publish.slug
    siteUrl = [string]$publish.siteUrl
    versionId = $null
  }
  $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8
}

foreach ($upload in $publish.upload.uploads) {
  $file = $filesByPath[[string]$upload.path]
  if (-not $file) {
    throw "Here.now requested an upload for an unexpected file: $($upload.path)"
  }
  $uploadHeaders = @{}
  foreach ($header in $upload.headers.PSObject.Properties) {
    $uploadHeaders[$header.Name] = [string]$header.Value
  }
  $null = Invoke-WebRequest -Uri $upload.url -Method $upload.method -Headers $uploadHeaders -InFile $file.FullName -UseBasicParsing
}

$finalizeBody = @{ versionId = [string]$publish.upload.versionId } | ConvertTo-Json -Compress
$finalized = Invoke-RestMethod -Uri $publish.upload.finalizeUrl -Method Post -Headers $headers -ContentType "application/json" -Body $finalizeBody
if (-not $finalized.success -or -not $finalized.siteUrl -or -not $finalized.currentVersionId) {
  throw "Here.now did not confirm that the site was published."
}

$state = [pscustomobject]@{
  slug = [string]$finalized.slug
  siteUrl = [string]$finalized.siteUrl
  primaryUrl = [string]$finalized.primaryUrl
  versionId = [string]$finalized.currentVersionId
}
$state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8

$shareUrl = if ($finalized.primaryUrl) { [string]$finalized.primaryUrl } else { [string]$finalized.siteUrl }
Write-Output "Published site: $shareUrl"
if ($finalized.primaryUrl -and $finalized.primaryUrl -ne $finalized.siteUrl) {
  Write-Output "Canonical Here.now URL: $($finalized.siteUrl)"
}
if ($finalized.warnings) {
  foreach ($warning in $finalized.warnings) {
    Write-Warning $warning
  }
}
if (Get-Command Set-Clipboard -ErrorAction SilentlyContinue) {
  Set-Clipboard -Value $shareUrl
  Write-Output "The link was copied to the clipboard."
}
=======
param(
  [switch]$DryRun
)

$ErrorActionPreference = "Stop"

$repoRoot = $PSScriptRoot
$credentialPath = Join-Path $HOME ".herenow\credentials"
$stateDirectory = Join-Path $HOME ".herenow\sites"
$statePath = Join-Path $stateDirectory "documents-test.json"
$baseUrl = "https://here.now"
$client = "copilot-sdk/vscode"

function Get-ContentType {
  param([string]$Path)

  switch ([System.IO.Path]::GetExtension($Path).ToLowerInvariant()) {
    ".css" { return "text/css; charset=utf-8" }
    ".gif" { return "image/gif" }
    ".html" { return "text/html; charset=utf-8" }
    ".ico" { return "image/x-icon" }
    ".jpeg" { return "image/jpeg" }
    ".jpg" { return "image/jpeg" }
    ".js" { return "text/javascript; charset=utf-8" }
    ".json" { return "application/json; charset=utf-8" }
    ".map" { return "application/json; charset=utf-8" }
    ".png" { return "image/png" }
    ".svg" { return "image/svg+xml" }
    ".txt" { return "text/plain; charset=utf-8" }
    ".webp" { return "image/webp" }
    ".woff" { return "font/woff" }
    ".woff2" { return "font/woff2" }
    default { return "application/octet-stream" }
  }
}

$rootFiles = @(
  "index.html",
  "styles.css",
  "app.js",
  "app-pages.js",
  "auth.js",
  "collab.js",
  "friends.js",
  "password-vault.js",
  "config.js",
  "favicon.svg",
  ".herenow\proxy.json"
)

$files = @()
foreach ($relativePath in $rootFiles) {
  $path = Join-Path $repoRoot $relativePath
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) {
    throw "Required site file is missing: $relativePath"
  }
  $files += Get-Item -LiteralPath $path
}

foreach ($directoryName in @("assets", "games")) {
  $directoryPath = Join-Path $repoRoot $directoryName
  if (-not (Test-Path -LiteralPath $directoryPath -PathType Container)) {
    throw "Required site directory is missing: $directoryName"
  }
  $files += Get-ChildItem -LiteralPath $directoryPath -File -Recurse
}

if ($files.Count -gt 2500) {
  throw "This site has $($files.Count) files; Here.now allows at most 2,500 files per version."
}

$manifest = @()
$filesByPath = @{}
$totalBytes = [long]0
foreach ($file in $files) {
  $relativePath = $file.FullName.Substring($repoRoot.Length).TrimStart([char[]]@("\", "/")).Replace("\", "/")
  $hash = (Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
  $manifest += @{
    path = $relativePath
    size = [long]$file.Length
    contentType = Get-ContentType -Path $file.FullName
    hash = $hash
  }
  $filesByPath[$relativePath] = $file
  $totalBytes += [long]$file.Length
}

if ($totalBytes -gt 10GB) {
  throw "This site exceeds Here.now's 10 GB per-version limit."
}

if ($DryRun) {
  Write-Output "Dry run: $($manifest.Count) files, $totalBytes bytes."
  $manifest | ForEach-Object { Write-Output "$($_.path) ($($_.size) bytes)" }
  return
}

if (-not (Test-Path -LiteralPath $credentialPath -PathType Leaf)) {
  throw "Here.now API key not found at $credentialPath. Sign in with Here.now first."
}

$apiKey = [System.IO.File]::ReadAllText($credentialPath).Trim()
if ([string]::IsNullOrWhiteSpace($apiKey)) {
  throw "Here.now API key file is empty: $credentialPath"
}

$headers = @{
  Authorization = "Bearer $apiKey"
  "X-HereNow-Client" = $client
}
$requestBody = @{
  files = $manifest
  displayName = "Docs"
  displayDescription = "A local-first document editor with games."
}

$state = $null
if (Test-Path -LiteralPath $statePath -PathType Leaf) {
  $state = Get-Content -LiteralPath $statePath -Raw | ConvertFrom-Json
}

if ($state -and $state.slug) {
  $uri = "$baseUrl/api/v1/publish/$([System.Uri]::EscapeDataString([string]$state.slug))"
  if ($state.versionId) {
    $requestBody.baseVersionId = [string]$state.versionId
  }
  $publish = Invoke-RestMethod -Uri $uri -Method Put -Headers $headers -ContentType "application/json" -Body ($requestBody | ConvertTo-Json -Depth 12 -Compress)
} else {
  $uri = "$baseUrl/api/v1/publish"
  $publish = Invoke-RestMethod -Uri $uri -Method Post -Headers $headers -ContentType "application/json" -Body ($requestBody | ConvertTo-Json -Depth 12 -Compress)
}

if (-not $publish.slug -or -not $publish.upload.versionId -or -not $publish.upload.finalizeUrl) {
  throw "Here.now did not return the required upload details."
}

if (-not $state) {
  New-Item -ItemType Directory -Path $stateDirectory -Force | Out-Null
  $state = [pscustomobject]@{
    slug = [string]$publish.slug
    siteUrl = [string]$publish.siteUrl
    versionId = $null
  }
  $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8
}

foreach ($upload in $publish.upload.uploads) {
  $file = $filesByPath[[string]$upload.path]
  if (-not $file) {
    throw "Here.now requested an upload for an unexpected file: $($upload.path)"
  }
  $uploadHeaders = @{}
  foreach ($header in $upload.headers.PSObject.Properties) {
    $uploadHeaders[$header.Name] = [string]$header.Value
  }
  $null = Invoke-WebRequest -Uri $upload.url -Method $upload.method -Headers $uploadHeaders -InFile $file.FullName -UseBasicParsing
}

$finalizeBody = @{ versionId = [string]$publish.upload.versionId } | ConvertTo-Json -Compress
$finalized = Invoke-RestMethod -Uri $publish.upload.finalizeUrl -Method Post -Headers $headers -ContentType "application/json" -Body $finalizeBody
if (-not $finalized.success -or -not $finalized.siteUrl -or -not $finalized.currentVersionId) {
  throw "Here.now did not confirm that the site was published."
}

$state = [pscustomobject]@{
  slug = [string]$finalized.slug
  siteUrl = [string]$finalized.siteUrl
  primaryUrl = [string]$finalized.primaryUrl
  versionId = [string]$finalized.currentVersionId
}
$state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $statePath -Encoding utf8

$shareUrl = if ($finalized.primaryUrl) { [string]$finalized.primaryUrl } else { [string]$finalized.siteUrl }
Write-Output "Published site: $shareUrl"
if ($finalized.primaryUrl -and $finalized.primaryUrl -ne $finalized.siteUrl) {
  Write-Output "Canonical Here.now URL: $($finalized.siteUrl)"
}
if ($finalized.warnings) {
  foreach ($warning in $finalized.warnings) {
    Write-Warning $warning
  }
}
if (Get-Command Set-Clipboard -ErrorAction SilentlyContinue) {
  Set-Clipboard -Value $shareUrl
  Write-Output "The link was copied to the clipboard."
}
>>>>>>> ca57b9e3a1d65f787735b211f47cb8e324597d31

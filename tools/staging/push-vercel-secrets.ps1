# Sends the staging portal's secret settings from a gitignored env file to the
# heaven-beauty-staging Vercel project (Production and Preview). Values are
# never printed. Needs the Vercel CLI signed in (`vercel login`).
#
#   .\tools\staging\push-vercel-secrets.ps1
#
# Run it again after changing a value: it replaces the existing setting.
param(
  [string]$EnvFile = ".env.vercel-staging",
  [string]$Project = "heaven-beauty-staging",
  [string]$Scope = "mark-s-team6"
)

$ErrorActionPreference = "Stop"
$keys = @(
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_SERVICE_ROLE_KEY",
  "CHECKOUT_RATE_LIMIT_SECRET"
)

if (-not (Test-Path $EnvFile)) { throw "Missing $EnvFile" }

$values = @{}
foreach ($line in Get-Content $EnvFile) {
  if ($line -match '^\s*([A-Z0-9_]+)=(.*)$') { $values[$Matches[1]] = $Matches[2].Trim().Trim('"') }
}

if ($values["NEXT_PUBLIC_SUPABASE_URL"] -notmatch "mpaljpubgydyohkqwalg") {
  throw "$EnvFile does not point at the staging Supabase project; refusing to send it."
}

$existing = vercel api "/v10/projects/$Project/env" --scope $Scope --raw | ConvertFrom-Json

foreach ($key in $keys) {
  if (-not $values[$key]) { throw "$key is empty in $EnvFile" }
  foreach ($old in @($existing.envs | Where-Object { $_.key -eq $key })) {
    vercel api "/v9/projects/$Project/env/$($old.id)" --scope $Scope -X DELETE --dangerously-skip-permissions --raw | Out-Null
  }
  $body = New-TemporaryFile
  try {
    $json = @{ key = $key; value = $values[$key]; type = "encrypted"; target = @("production", "preview") } |
      ConvertTo-Json -Compress
    # UTF-8 without a byte-order mark, on Windows PowerShell 5.1 and 7 alike.
    [System.IO.File]::WriteAllText($body.FullName, $json)
    $result = vercel api "/v10/projects/$Project/env" --scope $Scope -X POST --input $body --raw | ConvertFrom-Json
    if ($result.error) { throw "$key failed: $($result.error.message)" }
    Write-Host "$key added"
  } finally {
    Remove-Item $body -Force
  }
}

Write-Host "Done. The value of each setting was not printed."

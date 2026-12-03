# Backs up the database to a file on this computer.
#
#   $env:BACKUP_DATABASE_URL = "<direct database URL>"
#   powershell -ExecutionPolicy Bypass -File scripts\backup-db.ps1
#
# Needs pg_dump from the PostgreSQL command-line tools, the same major version as
# the database or newer. The files contain intern photos and personal data: keep
# them private and out of shared or synced folders.
[CmdletBinding()]
param(
  [string]$BackupDir = (Join-Path $HOME "TRCHR-backups"),
  [ValidateRange(1, 52)][int]$Keep = 4,
  [string]$PgDump = "pg_dump"
)

$ErrorActionPreference = "Stop"

if (-not $env:BACKUP_DATABASE_URL) { throw "Set BACKUP_DATABASE_URL to the direct database URL first." }

# Messages here never include the URL, because it carries the password.
$uri = $null
if (-not [System.Uri]::TryCreate($env:BACKUP_DATABASE_URL, [System.UriKind]::Absolute, [ref]$uri) -or
    @("postgres", "postgresql") -notcontains $uri.Scheme -or -not $uri.Host) {
  throw "BACKUP_DATABASE_URL is not a postgresql:// URL."
}
if ($uri.Host -like "*-pooler.*") { throw "Use the direct database URL, not the pooled one (-pooler)." }

$target = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($BackupDir)
$target = [System.IO.Path]::GetFullPath($target).TrimEnd("\")
$repository = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot "..")).TrimEnd("\")
if (($target + "\").StartsWith($repository + "\", [System.StringComparison]::OrdinalIgnoreCase)) {
  throw "Choose a backup folder outside the project, so backups are never committed."
}
if (-not (Get-Command $PgDump -ErrorAction SilentlyContinue)) {
  throw "pg_dump was not found. Install the PostgreSQL command-line tools, or pass -PgDump <path to pg_dump.exe>."
}

$user, $password = $uri.UserInfo.Split([char[]]":", 2)
$query = @{}
foreach ($pair in $uri.Query.TrimStart("?").Split("&")) {
  $name, $value = $pair.Split([char[]]"=", 2)
  if ($name) { $query[$name] = [System.Uri]::UnescapeDataString([string]$value) }
}

$connection = @{
  PGHOST           = $uri.Host
  PGPORT           = $(if ($uri.Port -gt 0) { "$($uri.Port)" } else { "5432" })
  PGUSER           = [System.Uri]::UnescapeDataString([string]$user)
  PGPASSWORD       = [System.Uri]::UnescapeDataString([string]$password)
  PGDATABASE       = [System.Uri]::UnescapeDataString($uri.AbsolutePath.TrimStart("/"))
  PGSSLMODE        = $query["sslmode"]
  PGCHANNELBINDING = $query["channel_binding"]
}

New-Item -ItemType Directory -Force -Path $target | Out-Null
$file = Join-Path $target ("trchr-{0}.dump" -f (Get-Date -Format "yyyyMMdd-HHmmss"))
$partial = "$file.partial"

$previous = @{}
try {
  foreach ($name in $connection.Keys) {
    $previous[$name] = [Environment]::GetEnvironmentVariable($name)
    [Environment]::SetEnvironmentVariable($name, $connection[$name])
  }
  $global:LASTEXITCODE = 0
  & $PgDump --format custom --no-owner --no-privileges --file $partial
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $partial)) {
    throw "The backup failed (pg_dump exit code $LASTEXITCODE). Older backups were kept."
  }
  Move-Item -LiteralPath $partial -Destination $file -Force
}
finally {
  if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Force }
  foreach ($name in $previous.Keys) { [Environment]::SetEnvironmentVariable($name, $previous[$name]) }
}

# Only files this script named are ever removed.
Get-ChildItem -LiteralPath $target -File |
  Where-Object { $_.Name -match "^trchr-\d{8}-\d{6}\.dump$" } |
  Sort-Object Name -Descending |
  Select-Object -Skip $Keep |
  ForEach-Object { Remove-Item -LiteralPath $_.FullName -Force }

$megabytes = [math]::Round((Get-Item -LiteralPath $file).Length / 1MB, 2)
Write-Output "Backup saved: $file ($megabytes MB, compressed)"

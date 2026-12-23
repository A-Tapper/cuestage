$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $repoRoot ".env"

if (-not (Test-Path $envFile)) {
  throw ".env file not found at $envFile"
}

$cfg = @{}
Get-Content $envFile | ForEach-Object {
  $line = $_.Trim()
  if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
    $parts = $line.Split("=", 2)
    $cfg[$parts[0].Trim()] = $parts[1].Trim().Trim('"').Trim("'")
  }
}

$deployHost = $cfg["DEPLOY_HOST"]
$deployUser = if ($cfg["DEPLOY_USER"]) { $cfg["DEPLOY_USER"] } else { "root" }
$deployPass = $cfg["DEPLOY_PASS"]
$directorPin = $cfg["DIRECTOR_PIN"]
$deployDomain = $cfg["DEPLOY_DOMAIN"]
$hostKey = $cfg["DEPLOY_HOSTKEY"]
$defaultLlmRouterUrl = $cfg["DEFAULT_LLM_ROUTER_URL"]
$teamMode = if ($cfg["CUESTAGE_TEAM"] -eq "0") { $false } else { $true }

if (-not $deployHost -or -not $deployPass) {
  throw "DEPLOY_HOST and DEPLOY_PASS must be set in .env"
}

if (-not $hostKey) {
  throw "Set DEPLOY_HOSTKEY to the independently verified SSH fingerprint"
}
if (-not $directorPin -or $directorPin -eq "2026") {
  throw "Set a private DIRECTOR_PIN before deploying"
}

$publicUrl = if ($deployDomain) { "https://$deployDomain" } else { "http://$deployHost" }

Write-Host "[1/4] Building production bundles locally..."
Push-Location $repoRoot
try {
  if ($teamMode) {
    & npm run build:team
  } else {
    & npm run build
  }
  if ($LASTEXITCODE -ne 0) { throw "Local production build failed" }
} finally {
  Pop-Location
}

$tmpRoot = Join-Path ([System.IO.Path]::GetTempPath()) ("annual-deploy-" + [System.Guid]::NewGuid().ToString("N").Substring(0, 8))
$stageDir = Join-Path $tmpRoot "bundle"
$tarPath = Join-Path $tmpRoot "annual-deploy.tar.gz"
$passwordFile = Join-Path $tmpRoot "password.txt"
$remoteTar = "/tmp/annual-" + [System.Guid]::NewGuid().ToString("N") + ".tar.gz"

try {
  New-Item -ItemType Directory -Path (Join-Path $stageDir "packages\shared") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $stageDir "apps\server") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $stageDir "apps\web") -Force | Out-Null
  New-Item -ItemType Directory -Path (Join-Path $stageDir "scripts") -Force | Out-Null

  Copy-Item (Join-Path $repoRoot "scripts\cleanup-uploads.mjs") (Join-Path $stageDir "scripts\cleanup-uploads.mjs")

  # Minimal workspace root (omits @annual/web devDependencies on VPS)
  $rootPkg = @{
    name       = "annual-presentation"
    version    = "1.0.0"
    private    = $true
    workspaces = @("packages/shared", "apps/server")
  } | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText((Join-Path $stageDir "package.json"), $rootPkg, (New-Object System.Text.UTF8Encoding($false)))

  Copy-Item (Join-Path $repoRoot "packages\shared\package.json") (Join-Path $stageDir "packages\shared\package.json")
  Copy-Item (Join-Path $repoRoot "packages\shared\dist") (Join-Path $stageDir "packages\shared\dist") -Recurse

  Copy-Item (Join-Path $repoRoot "apps\server\package.json") (Join-Path $stageDir "apps\server\package.json")
  Copy-Item (Join-Path $repoRoot "apps\server\dist") (Join-Path $stageDir "apps\server\dist") -Recurse

  $webDistSrc = if ($teamMode) { Join-Path $repoRoot "apps\web\team-dist" } else { Join-Path $repoRoot "apps\web\dist" }
  Copy-Item $webDistSrc (Join-Path $stageDir "apps\web\dist") -Recurse

  if ($teamMode) {
    New-Item -ItemType Directory -Path (Join-Path $stageDir "data") -Force | Out-Null
    foreach ($zipName in @("cuestage-skill.zip", "cuestage-brand.zip", "cuestage-mcp.zip", "cuestage-agent.zip")) {
      $zipSrc = Join-Path $repoRoot "data\$zipName"
      if (Test-Path $zipSrc) {
        Copy-Item $zipSrc (Join-Path $stageDir "data\$zipName")
      }
    }
  }

  $serverTemplatesSrc = Join-Path $repoRoot "data\server-templates"
  if (Test-Path $serverTemplatesSrc) {
    New-Item -ItemType Directory -Path (Join-Path $stageDir "data") -Force | Out-Null
    Copy-Item $serverTemplatesSrc (Join-Path $stageDir "data\server-templates") -Recurse -Force
  }

  Write-Host "[2/4] Archiving production bundle..."
  & tar -czf $tarPath -C $stageDir .
  if ($LASTEXITCODE -ne 0) { throw "tar failed" }

  Write-Host "[3/4] Uploading bundle to ${deployHost}..."
  # Keep credentials out of process arguments and the uploaded bundle.
  [System.IO.File]::WriteAllText($passwordFile, $deployPass, (New-Object System.Text.UTF8Encoding($false)))
  & pscp.exe -batch -hostkey $hostKey -pwfile $passwordFile $tarPath "${deployUser}@${deployHost}:$remoteTar"
  if ($LASTEXITCODE -ne 0) { throw "pscp upload failed" }

  Write-Host "[4/4] Installing server deps and restarting service..."
  $envLines = @(
    "PORT=3001"
    "HOST=127.0.0.1"
    "DIRECTOR_PIN=$directorPin"
    "PUBLIC_URL=$publicUrl"
    "DB_PATH=/var/lib/annual-presentation/presentation.sqlite"
    "UPLOADS_DIR=/var/lib/annual-presentation/uploads"
  )
  if ($teamMode) {
    $envLines += "CUESTAGE_TEAM=1"
  }
  if ($defaultLlmRouterUrl) {
    $envLines += "DEFAULT_LLM_ROUTER_URL=$defaultLlmRouterUrl"
  }
  if ($cfg["AI_ALLOWED_BASE_URLS"]) {
    $envLines += "AI_ALLOWED_BASE_URLS=$($cfg["AI_ALLOWED_BASE_URLS"])"
  }
  $b64Env = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes(($envLines -join "`n")))

  $remoteScript = @"
set -e
export PATH=/usr/local/bin:`$PATH
mkdir -p /opt/annual-presentation /var/lib/annual-presentation/uploads /var/lib/annual-presentation/backups
systemctl stop annual-presentation || true
if [ -f /var/lib/annual-presentation/presentation.sqlite ]; then
  TS=`$(date -u +%Y%m%dT%H%M%SZ)
  cp /var/lib/annual-presentation/presentation.sqlite "/var/lib/annual-presentation/backups/presentation-`$TS.sqlite"
  [ -f /var/lib/annual-presentation/presentation.sqlite-wal ] && cp /var/lib/annual-presentation/presentation.sqlite-wal "/var/lib/annual-presentation/backups/presentation-`$TS.sqlite-wal" || true
  [ -f /var/lib/annual-presentation/presentation.sqlite-shm ] && cp /var/lib/annual-presentation/presentation.sqlite-shm "/var/lib/annual-presentation/backups/presentation-`$TS.sqlite-shm" || true
  ls -1t /var/lib/annual-presentation/backups/presentation-*.sqlite 2>/dev/null | tail -n +21 | while read -r old; do
    rm -f "`$old" "`$old-wal" "`$old-shm"
  done
  echo "BACKUP_OK /var/lib/annual-presentation/backups/presentation-`$TS.sqlite"
fi
install -m 600 /dev/null /etc/annual-presentation.env
echo '$b64Env' | base64 -d > /etc/annual-presentation.env
rm -rf /opt/annual-presentation/apps /opt/annual-presentation/packages /opt/annual-presentation/data
tar -xzf $remoteTar -C /opt/annual-presentation
rm -f $remoteTar
cd /opt/annual-presentation
/usr/local/bin/npm install --omit=dev --no-audit --no-fund
cat > /etc/cron.d/cuestage-cleanup-uploads <<'CRON'
0 4 * * 0 root /usr/local/bin/node /opt/annual-presentation/scripts/cleanup-uploads.mjs --db /var/lib/annual-presentation/presentation.sqlite --uploads /var/lib/annual-presentation/uploads --min-age-hours 168 --apply >> /var/log/cuestage-cleanup.log 2>&1
CRON
chmod 644 /etc/cron.d/cuestage-cleanup-uploads
# Nightly database copy (VACUUM INTO is safe with WAL), last 14 kept. Uploads are NOT backed up.
cat > /etc/cron.d/cuestage-backup <<'CRON'
30 3 * * * root umask 077 && /usr/local/bin/node -e 'const fs=require("node:fs"),{DatabaseSync}=require("node:sqlite"),d="/var/lib/annual-presentation/backups/";new DatabaseSync("/var/lib/annual-presentation/presentation.sqlite",{readOnly:true}).prepare("VACUUM INTO ?").run(d+"nightly-"+new Date().toISOString().slice(0,10)+".sqlite");fs.readdirSync(d).filter(f=>f.startsWith("nightly-")).sort().slice(0,-14).forEach(f=>fs.unlinkSync(d+f))' >> /var/log/cuestage-backup.log 2>&1
CRON
chmod 644 /etc/cron.d/cuestage-backup
systemctl start annual-presentation
sleep 2
systemctl is-active annual-presentation
"@.Replace("`r`n", "`n")

  $remoteScript | & plink.exe -batch -ssh -hostkey $hostKey -pwfile $passwordFile "${deployUser}@${deployHost}" "sed '1s/^\xef\xbb\xbf//' | tr -d '\r' | bash -se"
  if ($LASTEXITCODE -ne 0) { throw "Remote deploy command failed" }

  Write-Host "DEPLOY_OK url=$publicUrl"
  Write-Host "Not backed up: /var/lib/annual-presentation/uploads"
} finally {
  if (Test-Path $tmpRoot) {
    Remove-Item -Recurse -Force $tmpRoot -ErrorAction SilentlyContinue
  }
}

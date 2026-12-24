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
$backupTarget = $cfg["DEPLOY_BACKUP_TARGET"]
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
# The value goes into a root crontab line, where spaces, quotes and % have a meaning of their own.
if ($backupTarget -and $backupTarget -notmatch '^(/|[A-Za-z0-9_.][A-Za-z0-9_.@-]*:)[A-Za-z0-9_./~-]*$') {
  throw "DEPLOY_BACKUP_TARGET must look like user@host:/path"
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
  Copy-Item (Join-Path $repoRoot "package-lock.json") (Join-Path $stageDir "package-lock.json")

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
  foreach ($name in @("DEFAULT_LLM_ROUTER_URL", "AI_ALLOWED_BASE_URLS", "AI_DEFAULT_API_KEY", "AI_DEFAULT_MODEL", "AI_TEAM_HOURLY_LIMIT", "CUESTAGE_BOOTSTRAP_TOKEN")) {
    if ($cfg[$name]) { $envLines += "$name=$($cfg[$name])" }
  }
  $b64Env = [Convert]::ToBase64String([System.Text.Encoding]::UTF8.GetBytes(($envLines -join "`n")))

  # Single-quoted here-string: bash gets this text as is, only the __NAME__ marks are replaced.
  $remoteScript = @'
set -e
export PATH=/usr/local/bin:$PATH
APP=/opt/annual-presentation
STATE=/var/lib/annual-presentation
ENV_FILE=/etc/annual-presentation.env
BACKUP_TARGET='__BACKUP_TARGET__'
stage=installing

finish() {
  code=$?
  trap - EXIT
  set +e
  if [ "$code" -ne 0 ] && [ "$stage" = swapping ]; then
    systemctl stop annual-presentation
    if [ -d "$APP.old" ]; then rm -rf "$APP"; mv "$APP.old" "$APP"; fi
    if [ -f "$ENV_FILE.old" ]; then mv "$ENV_FILE.old" "$ENV_FILE"; fi
    # After a crash loop systemd refuses to start the unit until its counter is cleared.
    systemctl reset-failed annual-presentation
    systemctl start annual-presentation
    sleep 2
    if systemctl is-active --quiet annual-presentation; then
      echo "DEPLOY_FAILED: the new release did not go live, the previous one is running again"
    else
      echo "DEPLOY_FAILED: the service is DOWN, see journalctl -u annual-presentation"
    fi
  elif [ "$code" -ne 0 ] && [ "$stage" = live ]; then
    echo "DEPLOY_FAILED: the new release is running, but the cron jobs were not set up"
  elif [ "$code" -ne 0 ]; then
    echo "DEPLOY_FAILED: the new release was not installed, the running service was not touched"
  fi
  rm -rf "$APP.next" "$ENV_FILE.next" __REMOTE_TAR__
  exit "$code"
}
trap finish EXIT

if [ -n "$BACKUP_TARGET" ] && ! command -v rsync >/dev/null; then
  echo "DEPLOY_BACKUP_TARGET needs rsync on the server: apt-get install rsync"
  exit 1
fi

# Everything that can fail on the network, memory or disk happens while the old release keeps running.
mkdir -p "$STATE/uploads" "$STATE/backups"
rm -rf "$APP.next"
mkdir -p "$APP.next"
tar -xzf __REMOTE_TAR__ -C "$APP.next"
install -m 600 /dev/null "$ENV_FILE.next"
echo '__ENV_B64__' | base64 -d > "$ENV_FILE.next"
(
  # If memory runs out, the kernel must kill npm and not the live service.
  echo 1000 2>/dev/null > /proc/self/oom_score_adj || true
  cd "$APP.next"
  nice npm ci --omit=dev --no-audit --no-fund </dev/null
)

stage=swapping
systemctl stop annual-presentation || true
if [ -f "$STATE/presentation.sqlite" ]; then
  TS=$(date -u +%Y%m%dT%H%M%SZ)
  cp "$STATE/presentation.sqlite" "$STATE/backups/presentation-$TS.sqlite"
  [ -f "$STATE/presentation.sqlite-wal" ] && cp "$STATE/presentation.sqlite-wal" "$STATE/backups/presentation-$TS.sqlite-wal" || true
  [ -f "$STATE/presentation.sqlite-shm" ] && cp "$STATE/presentation.sqlite-shm" "$STATE/backups/presentation-$TS.sqlite-shm" || true
  ls -1t "$STATE"/backups/presentation-*.sqlite 2>/dev/null | tail -n +21 | while read -r old; do
    rm -f "$old" "$old-wal" "$old-shm"
  done
  echo "BACKUP_OK $STATE/backups/presentation-$TS.sqlite"
fi
# A leftover .old comes from an interrupted deploy and is still the last release known to work.
if [ -d "$APP.old" ]; then rm -rf "$APP"; elif [ -d "$APP" ]; then mv "$APP" "$APP.old"; fi
if [ -f "$ENV_FILE" ] && [ ! -f "$ENV_FILE.old" ]; then mv "$ENV_FILE" "$ENV_FILE.old"; fi
mv "$APP.next" "$APP"
mv "$ENV_FILE.next" "$ENV_FILE"
systemctl start annual-presentation
# A crash loop can look active for a moment, so wait until the server answers.
node -e 'const end=Date.now()+45000;(async()=>{for(;;){try{if((await fetch("http://127.0.0.1:3001/api/health",{signal:AbortSignal.timeout(5000)})).ok)return}catch{}if(Date.now()>end)process.exit(1);await new Promise(r=>setTimeout(r,1000))}})()' </dev/null
systemctl is-active annual-presentation
stage=live
if [ -d "$APP.old" ]; then rm -rf "$APP.prev"; mv "$APP.old" "$APP.prev"; fi
rm -f "$ENV_FILE.old"

cat > /etc/cron.d/cuestage-cleanup-uploads <<'CRON'
0 4 * * 0 root /usr/local/bin/node /opt/annual-presentation/scripts/cleanup-uploads.mjs --db /var/lib/annual-presentation/presentation.sqlite --uploads /var/lib/annual-presentation/uploads --min-age-hours 168 --apply >> /var/log/cuestage-cleanup.log 2>&1
CRON
chmod 644 /etc/cron.d/cuestage-cleanup-uploads
# Nightly database copy (VACUUM INTO is safe with WAL), last 14 kept.
cat > /etc/cron.d/cuestage-backup <<'CRON'
30 3 * * * root umask 077 && /usr/local/bin/node -e 'const fs=require("node:fs"),{DatabaseSync}=require("node:sqlite"),d="/var/lib/annual-presentation/backups/";new DatabaseSync("/var/lib/annual-presentation/presentation.sqlite",{readOnly:true}).prepare("VACUUM INTO ?").run(d+"nightly-"+new Date().toISOString().slice(0,10)+".sqlite");fs.readdirSync(d).filter(f=>f.startsWith("nightly-")).sort().slice(0,-14).forEach(f=>fs.unlinkSync(d+f))' >> /var/log/cuestage-backup.log 2>&1
CRON
if [ -n "$BACKUP_TARGET" ]; then
  # No --delete: a file lost or cleaned up here stays recoverable there.
  SYNC="rsync -a --timeout=600 $STATE/backups $STATE/uploads $STATE/fonts $BACKUP_TARGET/"
  echo "45 3 * * * root $SYNC >> /var/log/cuestage-backup.log 2>&1" >> /etc/cron.d/cuestage-backup
  $SYNC --dry-run </dev/null || echo "WARNING: cannot copy to $BACKUP_TARGET, nightly off-disk copies will fail"
fi
chmod 644 /etc/cron.d/cuestage-backup
'@.Replace("`r`n", "`n").Replace("__REMOTE_TAR__", $remoteTar).Replace("__ENV_B64__", $b64Env).Replace("__BACKUP_TARGET__", "$backupTarget")

  $remoteScript | & plink.exe -batch -ssh -hostkey $hostKey -pwfile $passwordFile "${deployUser}@${deployHost}" "sed '1s/^\xef\xbb\xbf//' | tr -d '\r' | bash -se"
  if ($LASTEXITCODE -ne 0) { throw "Remote deploy command failed" }

  Write-Host "DEPLOY_OK url=$publicUrl"
  if ($backupTarget) {
    Write-Host "Nightly copies of the database, uploads and fonts go to $backupTarget"
  } else {
    Write-Host "Uploads and off-disk copies are NOT backed up. Set DEPLOY_BACKUP_TARGET=user@host:/path in .env and deploy again"
  }
} finally {
  if (Test-Path $tmpRoot) {
    Remove-Item -Recurse -Force $tmpRoot -ErrorAction SilentlyContinue
  }
}

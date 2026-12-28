# The desktop OCR helper's nightly run (ARCHITECTURE.md §5d "A second reading on the desktop").
# Started by the scheduled task install-task.ps1 makes; safe to run by hand.
#
#   .\run.ps1                 the nightly run: waits, reads until the deadline, may sleep the PC
#   .\run.ps1 -Minutes 10     a short run now, for trying it out; never sleeps
#
# If the NAS proxy signs with its own authority (the LAN setup, `tls internal`), copy its root
# certificate here once as proxy-ca.crt (the helper trusts it from there):
#   ssh <nas> "docker exec private-stock-caddy cat /data/caddy/pki/authorities/local/root.crt" > proxy-ca.crt
param([int]$Minutes = 0)

$ErrorActionPreference = "Stop"
$here = $PSScriptRoot
$repo = Resolve-Path (Join-Path $here "..\..")

$logs = Join-Path $here "logs"
New-Item -ItemType Directory -Force $logs | Out-Null
$log = Join-Path $logs ("{0:yyyy-MM-dd}.log" -f (Get-Date))

# Keep a month of logs.
Get-ChildItem $logs -Filter *.log | Where-Object LastWriteTime -lt (Get-Date).AddDays(-30) | Remove-Item

# The backup first: it takes a minute, and the reading may end by putting the PC to sleep. A failure is
# written down and does not stop the reading.
if ($Minutes -eq 0) {
    try { & (Join-Path $here "backup.ps1") *>&1 | Tee-Object -FilePath $log -Append }
    catch { "$_" | Tee-Object -FilePath $log -Append }
}

Push-Location $repo
try {
    # The helper imports @private-stock/core's built output; build it if a pull changed it.
    pnpm --filter @private-stock/core build *>> $log
    $pnpmArgs = @("--filter", "@private-stock/helper", "start")
    if ($Minutes -gt 0) { $pnpmArgs += @("--", "--minutes", "$Minutes") }
    pnpm @pnpmArgs *>&1 | Tee-Object -FilePath $log -Append
} finally {
    Pop-Location
}

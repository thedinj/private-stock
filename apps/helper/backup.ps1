# Tonight's copy of what the NAS cannot regenerate, kept on this PC (ARCHITECTURE.md §13).
#
#   .\backup.ps1        run.ps1 calls it first, every night; safe to run by hand
#
# The NAS joins its disks into one volume with nothing spare, so a copy there does not survive a
# failed disk. This takes the newest nightly copy of the database and the files with no other
# source. Nothing is ever deleted here but old database copies. Settings: backup.config.json,
# copied from backup.config.example.json. The copies hold accounts and the signing key, unencrypted.
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $false

$settings = Join-Path $PSScriptRoot "backup.config.json"
if (-not (Test-Path $settings)) { "Backup: no backup.config.json, so nothing was copied."; return }
$config = Get-Content $settings -Raw | ConvertFrom-Json

# Windows' own OpenSSH or Git's: whichever comes first. BatchMode, so it fails rather than asks.
$options = @("-i", ($config.key -replace "^~", $HOME), "-o", "BatchMode=yes", "-o", "ConnectTimeout=20")

function Invoke-Nas([string]$Command) {
    $answer = & ssh @options $config.nas $Command
    if ($LASTEXITCODE -ne 0) { throw "Backup: the NAS refused '$Command' (exit $LASTEXITCODE)." }
    $answer
}

$databases = Join-Path $config.to "database"
$files = Join-Path $config.to "files"
New-Item -ItemType Directory -Force $databases, $files | Out-Null

# The database: the newest whole copy, checked against the NAS's own sum before it gets its name.
$name = Invoke-Nas "ls $($config.dataDir)/backups" |
    Where-Object { $_ -match "^nightly-\d{8}T\d{6}Z\.db$" } | Sort-Object | Select-Object -Last 1
if (-not $name) { throw "Backup: the NAS has no nightly copy to take." }

$made = [datetime]::ParseExact($name.Substring(8, 15), "yyyyMMddTHHmmss", $null,
    [Globalization.DateTimeStyles]"AssumeUniversal,AdjustToUniversal")
if ($made -lt [datetime]::UtcNow.AddDays(-2)) {
    Write-Warning "Backup: the NAS's newest copy is $name. Its nightly backup has stopped."
}

$target = Join-Path $databases $name
if (Test-Path $target) {
    "Backup: already have $name."
} else {
    $partial = "$target.partial"
    & scp -q @options "$($config.nas):$($config.dataDir)/backups/$name" $partial
    if ($LASTEXITCODE -ne 0) { throw "Backup: copying $name failed (exit $LASTEXITCODE)." }

    $theirs = ((Invoke-Nas "sha256sum $($config.dataDir)/backups/$name") -split "\s+")[0]
    if ((Get-FileHash $partial -Algorithm SHA256).Hash -ne $theirs) {
        Remove-Item $partial
        throw "Backup: $name arrived damaged and was thrown away."
    }

    Move-Item $partial $target
    "Backup: copied $name ({0:n0} MB)." -f ((Get-Item $target).Length / 1MB)
}

# The files: added to and never deleted from, so one lost on the NAS is still here.
foreach ($item in $config.files) {
    & scp -q -r -p @options "$($config.nas):$($config.dataDir)/$item" $files
    if ($LASTEXITCODE -ne 0) { throw "Backup: copying $item failed (exit $LASTEXITCODE)." }
}
"Backup: copied $($config.files -join ', ')."

# The newest 30 and the newest of every month stay. Reached only once tonight's copy is safe.
$months = @{}
$index = 0
foreach ($copy in Get-ChildItem $databases -Filter "nightly-*.db" | Sort-Object Name -Descending) {
    $month = $copy.Name.Substring(8, 6)
    if ($index -ge 30 -and $months.ContainsKey($month)) { Remove-Item $copy.FullName }
    $months[$month] = $true
    $index++
}

# Both SDKs use pinned HTTPS archives. Only verified downloads enter the cache.
function Get-WishBoardPackage([string]$url, [string]$expected, [string]$package) {
    $cache = Split-Path -Parent $package
    [void][IO.Directory]::CreateDirectory($cache)
    if (-not (Test-Path -LiteralPath $package -PathType Leaf) -or (Get-FileHash -Algorithm SHA256 -LiteralPath $package).Hash -ne $expected) {
        # Never put a broken or interrupted download in the SDK cache.
        $partial = Join-Path $cache ([IO.Path]::GetRandomFileName())
        $curl = Join-Path $env:WINDIR 'System32\curl.exe'
        try {
            foreach ($attempt in 1..3) {
                try {
                    if ($attempt -ne 2 -and (Test-Path -LiteralPath $curl)) {
                        & $curl -q --fail --location --proto-redir '=https' --silent --show-error --max-time 90 --output $partial $url
                        if ($LASTEXITCODE -ne 0) { throw "curl.exe exited with $LASTEXITCODE" }
                    } else {
                        Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $partial -TimeoutSec 90
                    }
                    if ((Get-FileHash -Algorithm SHA256 -LiteralPath $partial).Hash -ne $expected) {
                        throw 'Unexpected SDK SHA256.'
                    }
                    break
                } catch {
                    if ($attempt -eq 3) { throw "Failed to download or verify $url. $($_.Exception.Message)" }
                    Write-Warning "Retrying SDK download. $($_.Exception.Message)"
                    Start-Sleep -Seconds $attempt
                }
            }
            Move-Item -LiteralPath $partial -Destination $package -Force
        } finally {
            if (Test-Path -LiteralPath $partial) { Remove-Item -LiteralPath $partial -Force }
        }
    }
}

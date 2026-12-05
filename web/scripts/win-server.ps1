param(
    [string]$BindHost = "127.0.0.1",
    [int]$Port = 8842,
    [switch]$StrictPort,
    [switch]$NoOpen,
    [string]$Root = ""
)

$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

if ([string]::IsNullOrWhiteSpace($Root)) {
    $ScriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
    $Root = (Resolve-Path (Join-Path $ScriptDir "..")).Path
} else {
    $Root = (Resolve-Path $Root).Path
}
if (-not $Root.EndsWith([System.IO.Path]::DirectorySeparatorChar)) {
    $RootWithSep = $Root + [System.IO.Path]::DirectorySeparatorChar
} else {
    $RootWithSep = $Root
}

$MimeTypes = @{
    ".html"  = "text/html; charset=utf-8"
    ".htm"   = "text/html; charset=utf-8"
    ".css"   = "text/css; charset=utf-8"
    ".js"    = "application/javascript; charset=utf-8"
    ".mjs"   = "application/javascript; charset=utf-8"
    ".json"  = "application/json; charset=utf-8"
    ".svg"   = "image/svg+xml"
    ".png"   = "image/png"
    ".jpg"   = "image/jpeg"
    ".jpeg"  = "image/jpeg"
    ".gif"   = "image/gif"
    ".ico"   = "image/x-icon"
    ".woff"  = "font/woff"
    ".woff2" = "font/woff2"
    ".ttf"   = "font/ttf"
    ".pdf"   = "application/pdf"
    ".md"    = "text/markdown; charset=utf-8"
    ".txt"   = "text/plain; charset=utf-8"
    ".wasm"  = "application/wasm"
}

if (-not [System.Net.HttpListener]::IsSupported) {
    Write-Error "HttpListener is not supported on this Windows environment."
    exit 2
}

# source: classroom portable launcher probes up to 20 sequential ports if default port is busy
$MaxAttempts = if ($StrictPort) { 1 } else { 20 }
$Listener = $null
$ActualPort = $Port

for ($i = 0; $i -lt $MaxAttempts; $i++) {
    $Candidate = $Port + $i
    $Prefix = "http://${BindHost}:${Candidate}/"
    $TryListener = New-Object System.Net.HttpListener
    $TryListener.Prefixes.Add($Prefix)
    try {
        $TryListener.Start()
        $Listener = $TryListener
        $ActualPort = $Candidate
        break
    } catch {
        try { $TryListener.Close() } catch {}
        if ($i -eq ($MaxAttempts - 1)) {
            Write-Error "Failed to bind any port starting at ${Port}: $($_.Exception.Message)"
            exit 3
        }
    }
}

$Url = "http://${BindHost}:${ActualPort}/"
Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  Study Companion Web (Portable Windows Launcher)" -ForegroundColor Cyan
Write-Host "  URL:  $Url" -ForegroundColor Green
Write-Host "  Root: $Root" -ForegroundColor Gray
Write-Host "  Keep this window open while using or presenting." -ForegroundColor Yellow
Write-Host "  Press Ctrl+C or close this window to stop the server." -ForegroundColor Yellow
Write-Host "============================================================" -ForegroundColor Cyan

if (-not $NoOpen) {
    try {
        Start-Process $Url | Out-Null
    } catch {
        Write-Warning "Could not open browser automatically. Please open: $Url"
    }
}

$WaitPollMs = 250 # source: short poll interval so Ctrl+C interrupts HttpListener promptly
try {
    while ($Listener.IsListening) {
        $ContextTask = $Listener.GetContextAsync()
        while (-not $ContextTask.AsyncWaitHandle.WaitOne($WaitPollMs)) {
            if (-not $Listener.IsListening) { break }
        }
        if (-not $Listener.IsListening) { break }
        $Context = $ContextTask.GetAwaiter().GetResult()
        $Request = $Context.Request
        $Response = $Context.Response

        try {
            $RawPath = $Request.Url.AbsolutePath
            $Decoded = [System.Uri]::UnescapeDataString($RawPath)
            if ($Decoded -eq "/" -or [string]::IsNullOrEmpty($Decoded)) {
                $Decoded = "/index.html"
            } elseif ($Decoded.EndsWith("/")) {
                $Decoded = $Decoded + "index.html"
            }

            $RelPath = $Decoded.TrimStart("/").Replace("/", [System.IO.Path]::DirectorySeparatorChar)
            $CandidatePath = [System.IO.Path]::GetFullPath((Join-Path $Root $RelPath))

            if (-not ($CandidatePath.StartsWith($RootWithSep, [System.StringComparison]::OrdinalIgnoreCase) -or $CandidatePath.Equals($Root, [System.StringComparison]::OrdinalIgnoreCase))) {
                $Response.StatusCode = 403
                $Bytes = [System.Text.Encoding]::UTF8.GetBytes("Forbidden")
                $Response.ContentType = "text/plain; charset=utf-8"
                $Response.ContentLength64 = $Bytes.Length
                $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
            } elseif (-not (Test-Path -LiteralPath $CandidatePath -PathType Leaf)) {
                $Response.StatusCode = 404
                $Bytes = [System.Text.Encoding]::UTF8.GetBytes("Not Found")
                $Response.ContentType = "text/plain; charset=utf-8"
                $Response.ContentLength64 = $Bytes.Length
                $Response.OutputStream.Write($Bytes, 0, $Bytes.Length)
            } else {
                $Ext = [System.IO.Path]::GetExtension($CandidatePath).ToLowerInvariant()
                $ContentType = if ($MimeTypes.ContainsKey($Ext)) { $MimeTypes[$Ext] } else { "application/octet-stream" }
                $Response.StatusCode = 200
                $Response.ContentType = $ContentType
                $Response.Headers["Cache-Control"] = "no-store"
                $FileStream = [System.IO.File]::OpenRead($CandidatePath)
                try {
                    $Response.ContentLength64 = $FileStream.Length
                    $FileStream.CopyTo($Response.OutputStream)
                } finally {
                    $FileStream.Dispose()
                }
            }
        } catch {
            try { $Response.StatusCode = 500 } catch {}
        } finally {
            try { $Response.OutputStream.Close() } catch {}
        }
    }
} finally {
    if ($Listener) {
        try { $Listener.Stop() } catch {}
        try { $Listener.Close() } catch {}
    }
}

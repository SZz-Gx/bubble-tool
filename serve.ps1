# serve.ps1 - Local HTTP server for the bubble-tool (Windows built-in PowerShell only, no python/node needed)
# Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File serve.ps1
# Optional: -NoBrowser (do not auto-open the browser), -StartPort N
#
# How it stops:
#   1. When the page is closed (pagehide sends /__shutdown) and no new request
#      arrives within 3 seconds -> auto exit (page refresh cancels the exit);
#   2. After 30 minutes without any request -> auto exit (fallback);
#   3. Ctrl+C stops manually.
# NOTE: keep this file pure ASCII - PowerShell 5.1 parses BOM-less files as ANSI.
param(
    [int]$StartPort = 8123,
    [switch]$NoBrowser
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path

# Find a free port starting from $StartPort
$listener = $null
$port = -1
for ($i = 0; $i -lt 10; $i++) {
    $candidate = $StartPort + $i
    try {
        $listener = New-Object System.Net.HttpListener
        $listener.Prefixes.Add("http://127.0.0.1:$candidate/")
        $listener.Start()
        $port = $candidate
        break
    } catch {
        if ($listener) { $listener.Close(); $listener = $null }
    }
}
if ($port -lt 0) {
    Write-Host "ERROR: no free port found in $StartPort..$($StartPort + 9). Close other programs and retry."
    exit 1
}

$url = "http://127.0.0.1:$port/bubble-tool.html"
Write-Host "Server running at $url"
Write-Host "Close the browser page to stop the server automatically. Press Ctrl+C to stop."
if (-not $NoBrowser) {
    Start-Process $url
}

$shutdownAt = $null        # shutdown deadline set after receiving the page-close signal
$lastActivity = Get-Date
$idleTimeout = New-TimeSpan -Minutes 30

try {
    while ($true) {
        # exit checks
        if ($shutdownAt -and (Get-Date) -ge $shutdownAt) { break }
        if ((Get-Date) - $lastActivity -gt $idleTimeout) { break }

        $async = $listener.BeginGetContext($null, $null)
        # wait for a request, polling exit conditions every 500ms
        while (-not $async.AsyncWaitHandle.WaitOne(500)) {
            if ($shutdownAt -and (Get-Date) -ge $shutdownAt) { break }
            if ((Get-Date) - $lastActivity -gt $idleTimeout) { break }
        }
        if ($shutdownAt -and (Get-Date) -ge $shutdownAt) { break }
        if ((Get-Date) - $lastActivity -gt $idleTimeout) { break }

        $ctx = $listener.EndGetContext($async)
        $req = $ctx.Request
        $res = $ctx.Response
        try {
            $p = $req.Url.AbsolutePath.TrimStart('/')
            if ($p -eq '__shutdown') {
                # page closed: exit in 3s unless a new request (page refresh) cancels it
                $shutdownAt = (Get-Date).AddSeconds(3)
                $res.StatusCode = 204
                continue
            }
            # normal request: cancel pending exit and refresh activity time
            $shutdownAt = $null
            $lastActivity = Get-Date
            if ($p -eq '') { $p = 'bubble-tool.html' }
            $fp = [IO.Path]::GetFullPath((Join-Path $root ($p -replace '/', [IO.Path]::DirectorySeparatorChar)))
            $rootFull = [IO.Path]::GetFullPath($root)
            if (-not $fp.StartsWith($rootFull, [StringComparison]::OrdinalIgnoreCase) -or -not (Test-Path -LiteralPath $fp -PathType Leaf)) {
                $res.StatusCode = 404
                continue
            }
            $bytes = [IO.File]::ReadAllBytes($fp)
            $ext = [IO.Path]::GetExtension($fp).ToLower()
            $mime = 'application/octet-stream'
            switch ($ext) {
                '.html' { $mime = 'text/html; charset=utf-8' }
                '.js'   { $mime = 'application/javascript' }
                '.mjs'  { $mime = 'application/javascript' }
                '.css'  { $mime = 'text/css' }
                '.json' { $mime = 'application/json' }
                '.pdf'  { $mime = 'application/pdf' }
            }
            $res.ContentType = $mime
            $res.ContentLength64 = $bytes.Length
            $res.OutputStream.Write($bytes, 0, $bytes.Length)
        } finally {
            $res.Close()
        }
    }
} finally {
    $listener.Close()
}

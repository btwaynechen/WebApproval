param(
  [int]$Port = 8000,
  [int]$MaxPortTries = 20
)

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$listener = $null
$started = $false
$activePrefix = $null

$contentTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css" = "text/css; charset=utf-8"
  ".js" = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".txt" = "text/plain; charset=utf-8"
}

try {
  for ($offset = 0; $offset -lt $MaxPortTries; $offset++) {
    $candidatePort = $Port + $offset
    $candidatePrefix = "http://localhost:$candidatePort/"
    $candidateListener = [System.Net.HttpListener]::new()
    $candidateListener.Prefixes.Add($candidatePrefix)

    try {
      $candidateListener.Start()
      $listener = $candidateListener
      $started = $true
      $activePrefix = $candidatePrefix
      break
    }
    catch {
      $candidateListener.Close()
    }
  }

  if (-not $started) {
    Write-Host "Could not find an open local port starting at $Port." -ForegroundColor Red
    Write-Host "Try again with a higher starting port, for example:" -ForegroundColor Yellow
    Write-Host "powershell -ExecutionPolicy Bypass -File .\serve.ps1 -Port 8100"
    return
  }

  Write-Host "Serving files from $root"
  Write-Host "Open $activePrefix in your browser"
  Start-Process $activePrefix

  while ($listener.IsListening) {
    $context = $listener.GetContext()
    $requestPath = $context.Request.Url.AbsolutePath.TrimStart("/")

    if ([string]::IsNullOrWhiteSpace($requestPath)) {
      $requestPath = "index.html"
    }

    $safePath = $requestPath.Replace("/", [System.IO.Path]::DirectorySeparatorChar)
    $fullPath = [System.IO.Path]::GetFullPath((Join-Path $root $safePath))

    if (-not $fullPath.StartsWith($root)) {
      $context.Response.StatusCode = 403
      $context.Response.Close()
      continue
    }

    if (Test-Path $fullPath -PathType Leaf) {
      $extension = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $contentType = $contentTypes[$extension]

      if (-not $contentType) {
        $contentType = "application/octet-stream"
      }

      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $context.Response.ContentType = $contentType
      $context.Response.ContentLength64 = $bytes.Length
      $context.Response.OutputStream.Write($bytes, 0, $bytes.Length)
      $context.Response.OutputStream.Close()
    }
    else {
      $context.Response.StatusCode = 404
      $message = [System.Text.Encoding]::UTF8.GetBytes("File not found")
      $context.Response.OutputStream.Write($message, 0, $message.Length)
      $context.Response.OutputStream.Close()
    }
  }
}
finally {
  if ($started -and $listener) {
    $listener.Stop()
    $listener.Close()
  }
}

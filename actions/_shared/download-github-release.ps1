param([string]$Url, [string]$Destination)

$ErrorActionPreference = 'Stop'
$partial = "$Destination.$(New-Guid).tmp"
$requestUrl = $Url
try {
  for ($attempt = 1; $attempt -le 3; $attempt++) {
    try {
      Invoke-WebRequest -Uri $requestUrl -OutFile $partial
    } catch {
      if ([int]$_.Exception.Response.StatusCode -ne 618 -or $attempt -eq 3) { throw }
      Write-Warning "HTTP 618 for $(Split-Path -Leaf $Destination); requesting a fresh GitHub release redirect"
      $requestUrl = "${Url}?release_retry=$(New-Guid)"
      continue
    }
    Move-Item -LiteralPath $partial -Destination $Destination -Force
    break
  }
} finally {
  Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
}

# 그래프공방 - 설치와 시작 스크립트가 함께 쓰는 함수들.
# Windows PowerShell 5.1 에서 돌아야 하므로 ?? , 삼항 연산자, && 를 쓰지 않는다.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
try { [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12 } catch {}

$script:OnWindows = ($PSVersionTable.PSEdition -eq 'Desktop') -or ($IsWindows -eq $true)
$script:AppName = '그래프공방'
$script:ModelRepo = 'unsloth/Qwen4-35B-A3B-GGUF'
$script:ModelQuant = 'UD-IQ4_XS'
$script:MmprojFile = 'mmproj-F16.gguf'
# 시험할 때만 바꾼다(가짜 GitHub/허깅페이스 주소).
$script:ReleaseApi = 'https://api.github.com/repos/ggml-org/llama.cpp/releases/latest'
$script:HfBase = 'https://huggingface.co'
if ($env:GG_RELEASE_API) { $script:ReleaseApi = $env:GG_RELEASE_API }
if ($env:GG_HF_BASE) { $script:HfBase = $env:GG_HF_BASE }

function Get-InstallDir {
  if ($env:GG_HOME) { return $env:GG_HOME }
  return (Join-Path $env:LOCALAPPDATA 'GraphGongbang')
}

function Say([string]$t) { Write-Host $t }
function Step([string]$n, [string]$t) { Write-Host ''; Write-Host "[$n] $t" -ForegroundColor Cyan }
function Ok([string]$t) { Write-Host "    $t" -ForegroundColor Green }
function Info([string]$t) { Write-Host "    $t" -ForegroundColor Gray }
function Warn([string]$t) { Write-Host "    주의: $t" -ForegroundColor Yellow }
function Fail([string]$t) { Write-Host ''; Write-Host "    $t" -ForegroundColor Red }

function Ask-YesNo([string]$q, [bool]$default = $true) {
  if ($env:GG_ASSUME_YES) { return $true }
  $hint = '[Y/n]'
  if (-not $default) { $hint = '[y/N]' }
  $a = Read-Host "    $q $hint"
  if ([string]::IsNullOrWhiteSpace($a)) { return $default }
  return ($a.Trim().ToLower() -in @('y', 'yes', 'ㅛ', '예', '네'))
}

function Read-Config([string]$dir) {
  $p = Join-Path $dir 'config.json'
  $cfg = [ordered]@{ port = 8080; ctx = 32768; nCpuMoe = 28; backend = ''; llamaTag = ''; installedAt = '' }
  if (Test-Path $p) {
    $j = Get-Content $p -Raw -Encoding UTF8 | ConvertFrom-Json
    foreach ($k in @($cfg.Keys)) { if ($null -ne $j.$k) { $cfg[$k] = $j.$k } }
  }
  return $cfg
}

function Save-Config([string]$dir, $cfg) {
  $p = Join-Path $dir 'config.json'
  $json = ($cfg | ConvertTo-Json)
  [IO.File]::WriteAllText($p, $json, (New-Object Text.UTF8Encoding($false)))
}

function Get-Json([string]$url) {
  return Invoke-RestMethod -Uri $url -Headers @{ 'User-Agent' = 'GraphGongbang-Installer' } -TimeoutSec 30
}

function Get-Curl {
  $c = Get-Command curl.exe -CommandType Application -ErrorAction SilentlyContinue
  if (-not $c) { $c = Get-Command curl -CommandType Application -ErrorAction SilentlyContinue }
  if ($c) { return ($c | Select-Object -First 1).Source }
  return $null
}

# 끊겨도 이어 받는다(curl -C -). Windows 10 1803 이후에는 curl.exe 가 기본으로 들어 있다.
function Get-File([string]$url, [string]$out, [string]$label, [long]$size = 0) {
  if ((Test-Path $out) -and $size -gt 0 -and ((Get-Item $out).Length -eq $size)) { Ok "$label - 이미 받아 두었어요"; return }
  $dir = Split-Path $out -Parent
  if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
  Info "$label 받는 중$(if ($size -gt 0) { ' (' + [math]::Round($size / 1GB, 1) + 'GB)' })"
  $curl = Get-Curl
  if ($curl) {
    $tries = 0
    while ($true) {
      $eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
      & $curl -L --fail --retry 5 --retry-delay 3 -C - -# -o $out $url
      $code = $LASTEXITCODE
      $ErrorActionPreference = $eap
      if ($code -eq 0) { break }
      $tries++
      if ($tries -ge 3) { throw "$label 을(를) 받지 못했어요. 인터넷 연결을 확인하고 설치를 다시 실행하면 이어서 받아요." }
      Warn "연결이 끊겨 이어 받는 중이에요 ($tries/3)"
      Start-Sleep -Seconds 3
    }
  } else {
    Invoke-WebRequest -Uri $url -OutFile $out -UseBasicParsing -Headers @{ 'User-Agent' = 'GraphGongbang-Installer' }
  }
  if ($size -gt 0 -and (Get-Item $out).Length -ne $size) { throw "$label 크기가 맞지 않아요. 설치를 다시 실행해 주세요." }
}

function Get-Gpu {
  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if (-not $smi -and $env:SystemRoot) {
    $p = Join-Path $env:SystemRoot 'System32\nvidia-smi.exe'
    if (Test-Path $p) { $smi = Get-Item $p }
  }
  if ($smi) {
    $path = $smi.Source
    if (-not $path) { $path = $smi.FullName }
    $eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
    try {
      $q = (& $path --query-gpu=name,memory.total,driver_version --format=csv,noheader,nounits 2>$null) | Select-Object -First 1
      $hdr = (& $path 2>$null) -join "`n"
      $cuda = $null
      if ($hdr -match 'CUDA Version:\s*([\d.]+)') { $cuda = [version]$Matches[1] }
      $parts = $q -split ',\s*'
      $ErrorActionPreference = $eap
      return [pscustomobject]@{ vendor = 'nvidia'; name = $parts[0].Trim(); vramMB = [int]$parts[1]; driver = $parts[2].Trim(); cuda = $cuda }
    } catch {}
    $ErrorActionPreference = $eap
  }
  try {
    $v = Get-CimInstance Win32_VideoController | Where-Object { $_.Name -match 'Radeon|AMD|Arc|NVIDIA' } | Select-Object -First 1
    if ($v) { return [pscustomobject]@{ vendor = 'other'; name = $v.Name; vramMB = 0; driver = $v.DriverVersion; cuda = $null } }
  } catch {}
  return [pscustomobject]@{ vendor = 'none'; name = ''; vramMB = 0; driver = ''; cuda = $null }
}

function Get-RamGB {
  try { return [math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory / 1GB) } catch {}
  try { return [math]::Round(((Get-Content /proc/meminfo -TotalCount 1) -replace '\D', '') / 1MB) } catch {}
  return 0
}

function Get-FreeGB([string]$path) {
  try {
    $root = [IO.Path]::GetPathRoot((Resolve-Path $path).Path)
    $d = New-Object IO.DriveInfo($root)
    return [math]::Floor($d.AvailableFreeSpace / 1GB)
  } catch { return -1 }
}

# 그래픽카드 메모리에 맞춰 전문가 층을 몇 개 CPU 로 보낼지 정한다(설계도: 12GB 에서 28).
function Get-StartCpuMoe([int]$vramMB) {
  if ($vramMB -ge 24000) { return 12 }
  if ($vramMB -ge 16000) { return 22 }
  if ($vramMB -ge 11500) { return 28 }
  if ($vramMB -ge 7500) { return 36 }
  return 99
}

function Test-Health([int]$port) {
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$port/health" -UseBasicParsing -TimeoutSec 2
    if ($r.StatusCode -eq 200) { return 'ok' }
    return 'off'
  } catch {
    $resp = $_.Exception.Response
    if ($resp -and [int]$resp.StatusCode -eq 503) { return 'loading' }
    return 'off'
  }
}

function Find-Model([string]$dir) {
  $m = Get-ChildItem -Path (Join-Path $dir 'models') -Filter "*$($script:ModelQuant)-00001-of-*.gguf" -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $m) { $m = Get-ChildItem -Path (Join-Path $dir 'models') -Filter "*$($script:ModelQuant)*.gguf" -ErrorAction SilentlyContinue | Select-Object -First 1 }
  if ($m) { return $m.FullName }
  return $null
}

function Open-Browser([string]$url) {
  if ($env:GG_NO_BROWSER) { Info "브라우저 열기 건너뜀: $url"; return }
  try { Start-Process $url } catch { Warn "브라우저를 열지 못했어요. 주소창에 $url 을 넣어 주세요." }
}

function Get-LlamaExe([string]$dir) {
  $exe = Join-Path $dir 'llama\llama-server.exe'
  if (-not $script:OnWindows) { $exe = Join-Path (Join-Path $dir 'llama') 'llama-server.exe' }
  return $exe
}

# 그래프공방 시작: llama-server 를 이 창에 붙여 띄우고, 준비되면 브라우저를 연다.
# 이 창을 닫으면 AI도 함께 꺼진다. 그래픽카드 메모리가 모자라면 설정을 낮춰 다시 시도한다.
. (Join-Path $PSScriptRoot 'common.ps1')

$dir = Get-InstallDir
$cfg = Read-Config $dir
$port = [int]$cfg.port
$url = "http://127.0.0.1:$port/"
$exe = Get-LlamaExe $dir
$appDir = Join-Path $dir 'app'
$logDir = Join-Path $dir 'logs'
if (-not (Test-Path $logDir)) { New-Item -ItemType Directory -Path $logDir | Out-Null }

try { $Host.UI.RawUI.WindowTitle = "$AppName - 이 창을 닫으면 AI가 꺼져요" } catch {}
Say ''
Say "  $AppName"

# 이미 켜져 있으면 브라우저만 연다
$h = Test-Health $port
if ($h -ne 'off') {
  Ok '이미 켜져 있어요. 브라우저를 열게요.'
  Open-Browser $url
  exit 0
}

if (-not (Test-Path $exe) -or -not (Test-Path (Join-Path $appDir 'index.html'))) {
  Fail '설치가 끝나지 않았어요. 받은 꾸러미의 install.bat을 먼저 실행해 주세요.'
  exit 1
}
if (-not $OnWindows) { & chmod +x $exe 2>$null }

# 8080 을 다른 프로그램이 쓰고 있으면 옆 번호로
function Test-PortBusy([int]$p) {
  try { $c = New-Object Net.Sockets.TcpClient; $c.Connect('127.0.0.1', $p); $c.Close(); return $true } catch { return $false }
}
if (Test-PortBusy $port) {
  foreach ($p in ($port + 1)..($port + 10)) { if (-not (Test-PortBusy $p)) { Warn "$port 번을 다른 프로그램이 쓰고 있어서 $p 번으로 열어요."; $port = $p; break } }
  $url = "http://127.0.0.1:$port/"
}

# 이 llama.cpp 가 아는 옵션만 쓴다(버전이 바뀌어도 시작이 막히지 않게)
# PowerShell 5.1 은 프로그램이 오류 줄에 쓴 내용을 예외로 바꾸므로 잠시 끈다
$eap = $ErrorActionPreference; $ErrorActionPreference = 'Continue'
$help = (& $exe --help 2>&1 | ForEach-Object { "$_" } | Out-String)
$ErrorActionPreference = $eap
function Has([string]$flag) { return $help -match ('(^|[\s,])' + [regex]::Escape($flag) + '([\s,=]|$)') }

$model = Find-Model $dir
$mmproj = Join-Path (Join-Path $dir 'models') $MmprojFile

function Build-Args([int]$cpuMoe) {
  $a = New-Object Collections.Generic.List[string]
  if ($model) {
    $a.AddRange([string[]]@('-m', $model))
    if ((Test-Path $mmproj) -and (Has '--mmproj')) { $a.AddRange([string[]]@('--mmproj', $mmproj)) }
    if (Has '--load-mode') { $a.AddRange([string[]]@('--load-mode', 'mmap')) }
    if (Has '--lazy-mode') { $a.AddRange([string[]]@('--lazy-mode', 'on')) }
    if (Has '-ot') { $a.AddRange([string[]]@('-ot', 'per_layer_token_embd=CPU')) }
    if ($cfg.backend -ne 'cpu') { $a.AddRange([string[]]@('-ngl', '99')) }
    if ($cfg.backend -ne 'cpu' -and (Has '--n-cpu-moe')) { $a.AddRange([string[]]@('--n-cpu-moe', "$cpuMoe")) }
    $a.AddRange([string[]]@('-c', "$($cfg.ctx)", '-np', '1'))
    if (Has '-fa') { $a.AddRange([string[]]@('-fa', 'on')) }
    if (Has '--spec-draft-n-max') { $a.AddRange([string[]]@('--spec-draft-n-max', '2')) }
    if (Has '--jinja') { $a.Add('--jinja') }
  }
  $a.AddRange([string[]]@('--host', '127.0.0.1', '--port', "$port", '--path', $appDir))
  return $a
}

$oomPattern = 'out of memory|cudaMalloc failed|failed to allocate|ErrorOutOfDeviceMemory|not enough memory|failed to create context'

# 모델이 없으면 llama-server 대신 화면만 띄운다(같은 주소라 브라우저에 저장된 작업이 그대로 보인다).
function Serve-ScreenOnly {
  $types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript'; '.css' = 'text/css'; '.svg' = 'image/svg+xml'; '.ico' = 'image/x-icon'; '.woff2' = 'font/woff2'; '.png' = 'image/png'; '.json' = 'application/json' }
  $root = (Resolve-Path $appDir).Path
  $l = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Parse('127.0.0.1'), $port)
  $l.Start()
  Ok "화면만 열었어요: $url  (이 창을 닫으면 꺼져요)"
  Open-Browser $url
  while ($true) {
    $c = $l.AcceptTcpClient()
    try {
      $s = $c.GetStream()
      $line = (New-Object IO.StreamReader($s)).ReadLine()
      $p = '/'
      if ($line -match '^\w+ (\S+)') { $p = [Uri]::UnescapeDataString(($Matches[1] -split '\?')[0]) }
      if ($p -eq '/') { $p = '/index.html' }
      $f = [IO.Path]::GetFullPath((Join-Path $root $p.TrimStart('/')))
      if ($f.StartsWith($root) -and (Test-Path $f -PathType Leaf)) {
        $body = [IO.File]::ReadAllBytes($f); $code = '200 OK'
        $ct = $types[[IO.Path]::GetExtension($f).ToLower()]
        if (-not $ct) { $ct = 'application/octet-stream' }
      } else { $body = [Text.Encoding]::UTF8.GetBytes('not found'); $code = '404 Not Found'; $ct = 'text/plain' }
      $head = [Text.Encoding]::ASCII.GetBytes("HTTP/1.1 $code`r`nContent-Type: $ct`r`nContent-Length: $($body.Length)`r`nConnection: close`r`n`r`n")
      $s.Write($head, 0, $head.Length); $s.Write($body, 0, $body.Length); $s.Flush()
    } catch {} finally { $c.Close() }
  }
}

if (-not $model) {
  Warn 'AI 모델이 없어요. 그래프 그리기와 편집만 쓸 수 있어요. install.bat을 다시 실행하면 모델을 받아요.'
  Serve-ScreenOnly
  exit 0
}

$tries = 0
while ($true) {
  $tries++
  $stamp = (Get-Date).ToString('yyyyMMdd-HHmmss')
  $out = Join-Path $logDir "server-$stamp.log"
  $err = Join-Path $logDir "server-$stamp.err.log"
  $args2 = Build-Args ([int]$cfg.nCpuMoe)
  # 경로에 빈칸이 있어도 되게 따옴표로 감싼다
  $argLine = ($args2 | ForEach-Object { if ($_ -match '\s') { '"' + $_ + '"' } else { $_ } }) -join ' '
  Set-Content -Path (Join-Path $logDir 'last-command.txt') -Value "`"$exe`" $argLine" -Encoding UTF8

  if ($model) { Info "AI를 불러오는 중이에요. 처음 한 번은 1~3분 걸려요. (--n-cpu-moe $($cfg.nCpuMoe))" }
  $sp = @{ FilePath = $exe; ArgumentList = $argLine; RedirectStandardOutput = $out; RedirectStandardError = $err; PassThru = $true; NoNewWindow = $true }
  $proc = Start-Process @sp

  $opened = $false
  $deadline = (Get-Date).AddMinutes(15)
  while (-not $proc.HasExited -and (Get-Date) -lt $deadline) {
    $h = Test-Health $port
    if (($h -eq 'ok' -or $h -eq 'loading') -and -not $opened) {
      # 화면은 AI가 다 뜨기 전에도 쓸 수 있다. 화면이 상태를 알아서 보여 준다.
      Open-Browser $url
      $opened = $true
    }
    if ($h -eq 'ok') { break }
    Start-Sleep -Milliseconds 700
  }

  if (-not $proc.HasExited -and (Test-Health $port) -eq 'ok') {
    Say ''
    Ok "준비됐어요. 브라우저에서 $url 을 쓰세요."
    Say '    이 창은 최소화해 두세요. 창을 닫으면 AI가 꺼져요.'
    $cfg.port = [int]$cfg.port
    Save-Config $dir $cfg
    $proc.WaitForExit()
    if ($proc.ExitCode -eq 0) { exit 0 }
  }
  if (-not $proc.HasExited) {
    Fail 'AI가 15분 안에 준비되지 않았어요. PC를 다시 켠 뒤 시도해 주세요.'
    try { $proc.Kill() } catch {}
    exit 1
  }

  $log = ''
  foreach ($f in @($err, $out)) { if (Test-Path $f) { $log += (Get-Content $f -Raw -ErrorAction SilentlyContinue) } }
  if ($log -match $oomPattern -and $cfg.backend -ne 'cpu' -and [int]$cfg.nCpuMoe -lt 48 -and $tries -lt 5) {
    $cfg.nCpuMoe = [int]$cfg.nCpuMoe + 6
    Save-Config $dir $cfg
    Warn "그래픽카드 메모리가 모자랐어요. AI 일부를 본체 메모리로 더 옮겨서(--n-cpu-moe $($cfg.nCpuMoe)) 다시 시도해요."
    Start-Sleep -Seconds 2
    continue
  }

  Fail 'AI가 멈췄어요.'
  $tail = ($log -split "`r?`n" | Where-Object { $_.Trim() } | Select-Object -Last 8) -join "`n    "
  if ($tail) { Info "마지막 기록:`n    $tail" }
  if ($log -match 'cudart|cublas|\.dll') { Say '    NVIDIA 드라이버를 최신으로 업데이트한 뒤 install.bat을 다시 실행해 주세요.' }
  Say "    기록 파일: $err"
  exit 1
}

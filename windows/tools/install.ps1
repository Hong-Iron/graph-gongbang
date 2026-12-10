# 그래프공방 설치: 점검 -> llama.cpp -> 모델 -> 화면 -> 바로가기.
# 몇 번을 다시 실행해도 된다. 이미 받은 파일은 건너뛰고 끊긴 파일은 이어 받는다.
param([switch]$SkipModel)
. (Join-Path $PSScriptRoot 'common.ps1')

$pkg = Split-Path $PSScriptRoot -Parent
$dir = Get-InstallDir
if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Path $dir | Out-Null }
$cfg = Read-Config $dir

Say ''
Say "  $AppName 설치"
Say "  설치 위치: $dir"
Say '  원본 엑셀·CSV 파일은 이 설치와 상관없이 그대로 남아요.'

try {
  # 1. 점검 -------------------------------------------------------------
  Step '1/5' '이 PC 점검'
  if (-not $OnWindows -and -not $env:GG_TEST) { throw 'Windows에서만 설치할 수 있어요.' }
  $gpu = Get-Gpu
  $ram = Get-RamGB
  if ($gpu.vendor -eq 'nvidia') {
    Ok ("그래픽카드: {0} ({1}GB, 드라이버 {2})" -f $gpu.name, [math]::Round($gpu.vramMB / 1024), $gpu.driver)
  } elseif ($gpu.vendor -eq 'other') {
    Warn "NVIDIA가 아닌 그래픽카드($($gpu.name))예요. Vulkan 버전으로 설치하지만 느릴 수 있어요."
  } else {
    Warn '쓸 수 있는 그래픽카드를 찾지 못했어요. CPU로만 돌려서 답이 아주 느려요.'
  }
  if ($ram -gt 0) {
    if ($ram -lt 24) { Warn "본체 메모리가 ${ram}GB예요. 32GB 이상을 권해요. 그래프 그리기는 문제없지만 AI가 느리거나 시작하지 못할 수 있어요." }
    else { Ok "본체 메모리: ${ram}GB" }
  }
  if ($gpu.vendor -eq 'nvidia' -and $gpu.vramMB -lt 11000) {
    Warn '그래픽카드 메모리가 12GB보다 작아요. AI 일부를 본체 메모리로 옮겨서 돌려요(더 느려요).'
  }

  # 어떤 llama.cpp 를 받을지: CUDA 13 드라이버면 13.x, 아니면 12.4, 그 외 Vulkan/CPU
  $backend = 'cpu'
  if ($gpu.vendor -eq 'nvidia') {
    if ($gpu.cuda -and $gpu.cuda -ge [version]'13.0') { $backend = 'cuda-13' }
    elseif ($gpu.cuda -and $gpu.cuda -ge [version]'12.4') { $backend = 'cuda-12' }
    else { Warn 'NVIDIA 드라이버가 오래됐어요(CUDA 12.4 미만). Vulkan 버전으로 설치해요. 드라이버를 업데이트한 뒤 다시 설치하면 더 빨라져요.'; $backend = 'vulkan' }
  } elseif ($gpu.vendor -eq 'other') { $backend = 'vulkan' }
  Info "실행 방식: $backend"

  # 2. llama.cpp --------------------------------------------------------
  Step '2/5' 'AI 실행 프로그램(llama.cpp) 받기'
  $rel = Get-Json $ReleaseApi
  $tag = $rel.tag_name
  $exe = Get-LlamaExe $dir
  if ((Test-Path $exe) -and $cfg.llamaTag -eq $tag -and $cfg.backend -eq $backend) {
    Ok "최신 버전($tag)이 이미 있어요"
  } else {
    $pat = switch ($backend) {
      'cuda-13' { '^llama-.*-bin-win-cuda-13[\d.]*-x64\.zip$' }
      'cuda-12' { '^llama-.*-bin-win-cuda-12[\d.]*-x64\.zip$' }
      'vulkan'  { '^llama-.*-bin-win-vulkan-x64\.zip$' }
      default   { '^llama-.*-bin-win-cpu-x64\.zip$' }
    }
    $main = $rel.assets | Where-Object { $_.name -match $pat } | Select-Object -First 1
    if (-not $main) { throw "llama.cpp $tag 에서 이 PC용 파일을 찾지 못했어요. 잠시 뒤 다시 실행해 주세요." }
    $files = @($main)
    if ($backend -like 'cuda-*') {
      $ver = ($main.name -replace '^.*-cuda-([\d.]+)-x64\.zip$', '$1')
      $rt = $rel.assets | Where-Object { $_.name -eq "cudart-llama-bin-win-cuda-$ver-x64.zip" } | Select-Object -First 1
      if ($rt) { $files += $rt }
    }
    $tmp = Join-Path $dir 'download'
    $llama = Join-Path $dir 'llama'
    if (Test-Path $llama) { Remove-Item $llama -Recurse -Force }
    New-Item -ItemType Directory -Path $llama | Out-Null
    foreach ($f in $files) {
      $zip = Join-Path $tmp $f.name
      Get-File $f.browser_download_url $zip $f.name ([long]$f.size)
      Expand-Archive -Path $zip -DestinationPath $llama -Force
    }
    # 압축 안에 폴더가 한 겹 더 있는 경우
    if (-not (Test-Path $exe)) {
      $found = Get-ChildItem $llama -Recurse -Filter 'llama-server.exe' | Select-Object -First 1
      if ($found) { Get-ChildItem $found.DirectoryName | Move-Item -Destination $llama -Force }
    }
    if (-not (Test-Path $exe)) { throw '받은 파일에 llama-server.exe가 없어요. 설치를 다시 실행해 주세요.' }
    if ($OnWindows) { Get-ChildItem $llama -Recurse | Unblock-File -ErrorAction SilentlyContinue }
    Ok "llama.cpp $tag 준비됨"
    $cfg.llamaTag = $tag
    $cfg.backend = $backend
  }

  # 3. 모델 -------------------------------------------------------------
  Step '3/5' "AI 모델 받기 (Qwen4-35B-A3B $ModelQuant + 그림 부품)"
  $models = Join-Path $dir 'models'
  if (-not (Test-Path $models)) { New-Item -ItemType Directory -Path $models | Out-Null }
  if ($SkipModel) {
    Warn '모델 받기를 건너뛰었어요. AI 없이 그래프만 쓸 수 있어요.'
  } else {
    $info = Get-Json "$HfBase/api/models/$ModelRepo`?blobs=true"
    $want = @($info.siblings | Where-Object { $_.rfilename -like "$ModelQuant/*.gguf" -or $_.rfilename -eq $MmprojFile })
    if (-not ($want | Where-Object { $_.rfilename -like "$ModelQuant/*" })) { throw "모델 저장소에서 $ModelQuant 파일을 찾지 못했어요." }
    $need = 0
    foreach ($w in $want) {
      $p = Join-Path $models (Split-Path $w.rfilename -Leaf)
      $have = 0
      if (Test-Path $p) { $have = (Get-Item $p).Length }
      $need += [math]::Max(0, [long]$w.size - $have)
    }
    $free = Get-FreeGB $dir
    $needGB = [math]::Ceiling($need / 1GB) + 2
    if ($free -ge 0 -and $free -lt $needGB) {
      throw "디스크 공간이 모자라요. ${needGB}GB가 필요한데 ${free}GB 남았어요. 공간을 비우고 다시 실행해 주세요. (이미 받은 부분은 이어 받아요)"
    }
    Info ("모두 {0}GB, 이 중 {1}GB를 새로 받아요. 인터넷 속도에 따라 30분~2시간 걸려요. 창을 닫아도 다음에 이어 받아요." -f [math]::Round((($want | Measure-Object size -Sum).Sum) / 1GB, 1), [math]::Round($need / 1GB, 1))
    $i = 0
    foreach ($w in $want) {
      $i++
      $leaf = Split-Path $w.rfilename -Leaf
      $url = "$HfBase/$ModelRepo/resolve/main/$($w.rfilename)"
      Get-File $url (Join-Path $models $leaf) "($i/$($want.Count)) $leaf" ([long]$w.size)
    }
    Ok '모델 준비됨'
  }

  # 4. 화면 -------------------------------------------------------------
  Step '4/5' '그래프공방 화면 복사'
  $src = Join-Path $pkg 'app'
  if (-not (Test-Path (Join-Path $src 'index.html'))) { throw '꾸러미에 app 폴더가 없어요. 받은 압축 파일을 모두 푼 다음 install.bat을 실행해 주세요.' }
  $dst = Join-Path $dir 'app'
  if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
  Copy-Item $src $dst -Recurse
  Copy-Item (Join-Path $pkg 'tools') (Join-Path $dir 'tools') -Recurse -Force
  Copy-Item (Join-Path $pkg 'start.bat') (Join-Path $dir 'start.bat') -Force
  Ok '화면 준비됨'

  # 5. 설정과 바로가기 ---------------------------------------------------
  Step '5/5' '설정과 바로가기'
  if (-not $cfg.installedAt) { $cfg.nCpuMoe = Get-StartCpuMoe $gpu.vramMB }
  $cfg.installedAt = (Get-Date).ToString('s')
  Save-Config $dir $cfg
  Info "AI 일부를 본체 메모리로 옮기는 수(--n-cpu-moe): $($cfg.nCpuMoe)"
  if ($OnWindows) {
    try {
      $desk = [Environment]::GetFolderPath('Desktop')
      $sh = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desk "$AppName.lnk"))
      $sh.TargetPath = Join-Path $dir 'start.bat'
      $sh.WorkingDirectory = $dir
      $ico = Join-Path $dir 'app\favicon.ico'
      if (Test-Path $ico) { $sh.IconLocation = $ico }
      $sh.WindowStyle = 7
      $sh.Save()
      Ok "바탕화면에 「$AppName」 바로가기를 만들었어요"
    } catch { Warn '바로가기를 만들지 못했어요. 설치 폴더의 start.bat을 직접 실행하면 돼요.' }
  }
  $dl = Join-Path $dir 'download'
  if (Test-Path $dl) { Remove-Item $dl -Recurse -Force -ErrorAction SilentlyContinue }

  Say ''
  Ok '설치를 마쳤어요.'
  Say '    다음부터는 바탕화면의 「그래프공방」을 두 번 누르면 열려요.'
  Say ''
  if (-not $env:GG_NO_START -and (Ask-YesNo '지금 바로 열까요?')) {
    & (Join-Path (Join-Path $dir 'tools') 'start.ps1')
  }
  exit 0
} catch {
  Fail "설치를 마치지 못했어요: $($_.Exception.Message)"
  Say '    install.bat을 다시 실행하면 멈춘 곳부터 이어서 해요.'
  exit 1
}

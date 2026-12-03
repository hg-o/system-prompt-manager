# 모든 테스트를 돌리고 tests\expected 의 기대 결과와 비교한다.
#   powershell -File tests\run-all.ps1            비교만 한다 (다르면 어떤 줄이 다른지 보여준다)
#   powershell -File tests\run-all.ps1 -Update    지금 결과를 기대 결과로 저장한다 (동작을 일부러 바꿨을 때)
#   powershell -File tests\run-all.ps1 -Only server
param([switch]$Update, [string[]]$Only = @())
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$here = $PSScriptRoot
$suites = @(
  @{ name = "demo" },                                 # 시연용(정적) 모드 전체 흐름
  @{ name = "server"; live = $true },                 # 서버 흉내: 저장, 동시 추가, 잠금, 권한, 휴지통, BYK 항목, 계정
  @{ name = "server-trash"; live = $true },           # 서버만: 휴지통 비우기, 복원
  @{ name = "deep-links" },                          # 버전·단계 주소, 링크 공유
  @{ name = "save-experiment"; live = $true },        # 실험안 작성의 저장 버튼
  @{ name = "save-comparisons"; live = $true },       # 비교 이미지 저장 버튼
  @{ name = "lock-conflicts"; live = $true },         # 수정 중인 곳과 충돌하는 동작 막기
  @{ name = "lock-release"; live = $true },           # 잠금이 풀리는 때
  @{ name = "design-images"; live = $true },          # 직접 작성한 설계안의 이미지 첨부
  @{ name = "vote-criteria"; live = $true },          # 의견수렴중의 투표 기준
  @{ name = "loading"; live = $true },                # 로딩 속도: 미리 불러오기, 받은 이미지 보관, 시트 읽는 횟수
  @{ name = "loading-nostore"; live = $true },        # 브라우저 보관소를 쓸 수 없을 때
  @{ name = "tickets"; live = $true },                # Ticket 작성, Admin 목록, 확인 / 처리 완료, 레드닷
  @{ name = "image-viewer" },                         # 이미지 크게 보기
  @{ name = "overflow" },                             # 가로로 넘치는 요소 (넓은 화면)
  @{ name = "overflow"; as = "overflow-narrow"; w = 700 },   # 창 700 = 화면 폭 666 (태블릿 세로)
  @{ name = "overflow"; as = "overflow-phone"; frame = 400 }, # 화면 폭 400 (휴대폰). 480 이하 규칙이 걸린다
  @{ name = "overflow"; as = "overflow-phone-small"; frame = 320 },
  @{ name = "styles" },                               # 화면별 계산된 스타일 (CSS 를 정리해도 모양이 그대로인지)
  @{ name = "styles"; as = "styles-narrow"; w = 700 },
  @{ name = "styles"; as = "styles-phone"; frame = 400 }
)
$utf8 = New-Object Text.UTF8Encoding $false
$failed = @()
foreach ($s in $suites) {
  $as = if ($s.as) { $s.as } else { $s.name }
  if ($Only.Count -and ($Only -notcontains $as)) { continue }
  $w = if ($s.w) { $s.w } else { 1400 }
  $live = [bool]$s.live
  $frame = if ($s.frame) { $s.frame } else { 0 }
  # 테스트가 멈추면(예: alert) 90초 뒤에 그만둔다
  $job = Start-Job -ScriptBlock { param($here, $name, $live, $w, $frame) if ($live) { & "$here\run.ps1" -Test $name -Live -W $w -Frame $frame } else { & "$here\run.ps1" -Test $name -W $w -Frame $frame } } -ArgumentList $here, $s.name, $live, $w, $frame
  if (Wait-Job $job -Timeout 90) { $out = (Receive-Job $job) -join "`n" } else {
    $out = "HUNG"
    Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | Where-Object { $_.CommandLine -like "*--headless*" } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -Confirm:$false -ErrorAction SilentlyContinue }
    Stop-Job $job
  }
  Remove-Job $job -Force
  # 실행할 때마다 달라지는 id 는 가린다
  $out = [regex]::Replace($out, '\b(ver|exp|cmp|des|design|sub|img|vote|op)_[a-z0-9]{6,}', '$1_ID')
  $file = "$here\expected\$as.txt"
  if ($Update) { [IO.File]::WriteAllText($file, $out + "`n", $utf8); "saved  $as"; continue }
  $want = if (Test-Path $file) { [IO.File]::ReadAllText($file, [Text.Encoding]::UTF8).TrimEnd() } else { "(기대 결과 파일이 없습니다)" }
  if ($out.TrimEnd() -eq $want) { "ok     $as" } else {
    $failed += $as
    "FAIL   $as"
    $a = $want -split "`n"; $b = $out -split "`n"
    for ($i = 0; $i -lt [Math]::Max($a.Count, $b.Count); $i++) { if ($a[$i] -ne $b[$i]) { "  줄 $($i + 1)"; "    기대: $($a[$i])"; "    결과: $($b[$i])"; break } }
  }
}
if (-not $Update) { if ($failed.Count) { "실패: $($failed -join ', ')"; exit 1 } else { "모두 통과" } }

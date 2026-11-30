# 테스트 하나를 헤드리스 Edge 로 돌리고 결과(<pre id="RESULT">)를 출력한다.
#   powershell -File tests\run.ps1 -Test demo
#   powershell -File tests\run.ps1 -Test server -Live        (Code.gs 를 브라우저에서 돌리는 서버 흉내: gas_shim.js)
#   powershell -File tests\run.ps1 -Test demo -Shot out.png   (결과 대신 화면을 찍는다)
#   powershell -File tests\run.ps1 -Test server -Live -Sheets (결과 뒤에 저장된 내용 전체를 붙인다: 모든 시트의 모든 행, Drive 파일, 스크립트 속성.
#       저장 코드를 고치기 전과 후에 이 출력을 비교하면 저장되는 데이터가 한 글자도 달라지지 않았는지 알 수 있다)
#   powershell -File tests\run.ps1 -Test styles -Frame 400    (화면을 폭 400px 프레임 안에 띄운다.
#       헤드리스 Edge 는 창을 약 550px 아래로 줄이지 못하므로 휴대폰 폭은 이렇게 본다. -W 로 줄인 폭은 실제로는 34px 더 좁고 518px 에서 멈춘다)
param([string]$Test, [switch]$Live, [string]$Pre = "", [string]$Shot = "", [int]$W = 1400, [int]$H = 1400, [int]$Frame = 0, [switch]$Sheets)
$here = $PSScriptRoot
$repo = Split-Path $here -Parent
$work = Join-Path $here ".work"
New-Item -ItemType Directory -Force $work | Out-Null
Copy-Item "$repo\index.html", "$repo\style.css", "$repo\app.js", "$repo\image.js", "$here\gas_shim.js" $work -Force
Copy-Item "$repo\apps-script\Code.gs" "$work\Code.js" -Force
# 실행마다 새 브라우저 프로필을 쓴다 (지난 실행의 로그인 상태가 남으면 결과가 달라진다). 지난 프로필은 지울 수 있으면 지운다
Get-ChildItem $work -Directory -Filter "profile-*" -ErrorAction SilentlyContinue | ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }
$profile = Join-Path $work ("profile-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$utf8 = New-Object Text.UTF8Encoding $false
$html = [IO.File]::ReadAllText("$work\index.html", [Text.Encoding]::UTF8)
$suite = [IO.File]::ReadAllText("$here\suites\$Test.html", [Text.Encoding]::UTF8)
if ($Live) { $html = $html.Replace('<script src="image.js"></script>', '<script src="gas_shim.js"></script><script src="Code.js" charset="utf-8"></script><script src="image.js"></script>') }
$at = $html.LastIndexOf("</body>")
$html = $html.Substring(0, $at) + "<script>$Pre</script>$suite" + $html.Substring($at)
if ($Sheets) {
  $dump = [IO.File]::ReadAllText("$here\dump_sheets.html", [Text.Encoding]::UTF8)
  $at = $html.LastIndexOf("</body>")
  $html = $html.Substring(0, $at) + $dump + $html.Substring($at)
}
if ($Frame) {
  # 프레임 안의 화면이 결과를 다 적으면 바깥 문서로 보낸다 (file:// 끼리는 서로의 문서를 읽을 수 없어 postMessage 를 쓴다)
  $relay = '<script>(function w(){var r=document.getElementById("RESULT");if(r)parent.postMessage(r.textContent,"*");else setTimeout(w,50);})();</script>'
  $at = $html.LastIndexOf("</body>")
  $html = $html.Substring(0, $at) + $relay + $html.Substring($at)
}
[IO.File]::WriteAllText("$work\run.html", $html, $utf8)
$page = "run.html"
if ($Frame) {
  $outer = '<!DOCTYPE html><html><head><meta charset="UTF-8"></head><body style="margin:0"><iframe src="run.html" style="border:0;width:' + $Frame + 'px;height:' + ($H - 150) + 'px"></iframe><script>addEventListener("message",function(e){var p=document.createElement("pre");p.id="RESULT";p.textContent=e.data;document.body.appendChild(p);});</script></body></html>'
  [IO.File]::WriteAllText("$work\frame.html", $outer, $utf8)
  $page = "frame.html"
}
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$url = "file:///" + ($work -replace "\\", "/") + "/" + $page
$common = @("--headless=new", "--disable-gpu", "--allow-file-access-from-files", "--user-data-dir=$profile", "--virtual-time-budget=30000", "--window-size=$W,$H", '--host-resolver-rules="MAP * ~NOTFOUND"') # 마지막 것: 바깥 주소(글꼴 CDN)를 막아 결과가 네트워크에 좌우되지 않게 한다
if ($Shot) {
  Start-Process $edge -ArgumentList ($common + @("--hide-scrollbars", "--screenshot=$Shot", $url)) -RedirectStandardOutput "$work\o.txt" -RedirectStandardError "$work\e.txt" -Wait -NoNewWindow
  "shot $Shot"
} else {
  Start-Process $edge -ArgumentList ($common + @("--dump-dom", $url)) -RedirectStandardOutput "$work\out.html" -RedirectStandardError "$work\err.txt" -Wait -NoNewWindow
  $o = [IO.File]::ReadAllText("$work\out.html", [Text.Encoding]::UTF8)
  $m = [regex]::Match($o, '(?s)<pre id="RESULT"[^>]*>(.*?)</pre>')
  if ($m.Success) { [Net.WebUtility]::HtmlDecode($m.Groups[1].Value) } else { "NO RESULT (테스트 스크립트가 끝까지 가지 못했습니다)" }
}

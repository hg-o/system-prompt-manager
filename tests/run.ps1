# 테스트 하나를 헤드리스 Edge 로 돌리고 결과(<pre id="RESULT">)를 출력한다.
#   powershell -File tests\run.ps1 -Test demo
#   powershell -File tests\run.ps1 -Test server -Live        (Code.gs 를 브라우저에서 돌리는 서버 흉내: gas_shim.js)
#   powershell -File tests\run.ps1 -Test demo -Shot out.png   (결과 대신 화면을 찍는다)
param([string]$Test, [switch]$Live, [string]$Pre = "", [string]$Shot = "", [int]$W = 1400, [int]$H = 1400)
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
[IO.File]::WriteAllText("$work\run.html", $html, $utf8)
$edge = "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
$url = "file:///" + ($work -replace "\\", "/") + "/run.html"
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

# 테스트

코드를 고친 뒤 화면과 서버가 전과 똑같이 동작하는지 확인하는 테스트입니다. 헤드리스 Edge로 실제 화면(`index.html`)을 띄워 버튼을 누르고 결과를 적은 뒤, `expected/`에 저장해 둔 결과와 비교합니다.

## 실행

Windows PowerShell에서 실행합니다. Edge가 `C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`에 있어야 합니다.

```powershell
powershell -File tests\run-all.ps1                  # 전부 돌리고 expected 와 비교. 다르면 처음 달라진 줄을 보여줍니다
powershell -File tests\run-all.ps1 -Only server     # 하나만
powershell -File tests\run-all.ps1 -Update          # 지금 결과를 expected 로 저장 (동작을 일부러 바꿨을 때만)
powershell -File tests\run.ps1 -Test server -Live   # 하나를 돌려 결과만 출력
```

전부 돌리는 데 3분쯤 걸립니다. 바깥 주소(글꼴 CDN)는 막고 돌리므로 네트워크가 없어도 됩니다.

## 구성

| 경로 | 설명 |
| --- | --- |
| `run.ps1` | 테스트 하나를 돌립니다. `index.html` 끝에 `suites/<이름>.html`의 스크립트를 붙여 `.work/run.html`을 만들고 Edge로 엽니다. 스크립트가 `<pre id="RESULT">`에 적은 글이 결과입니다. |
| `run-all.ps1` | 테스트 목록(이름, 서버 흉내 여부, 화면 폭)을 차례로 돌리고 `expected/`와 비교합니다. 실행마다 달라지는 id는 가립니다. |
| `dump_sheets.html` | `run.ps1 -Sheets`가 붙이는 스크립트. 저장된 내용 전체를 결과 뒤에 적습니다. |
| `gas_shim.js` | Apps Script 흉내. `SpreadsheetApp`, `DriveApp`, `PropertiesService`, `LockService`, `google.script.run` 등을 메모리로 흉내 내어 `apps-script/Code.gs`를 브라우저에서 그대로 실행합니다(`-Live`). 시트 내용은 `window.__sheets`, 스크립트 속성은 `window.__props`, Drive 파일은 `window.__files`로 볼 수 있습니다. `setInterval`은 꺼 두었으므로 주기 동작(다른 사람 변경 받아 오기, 잠금 이어 가기)은 `ImagePage.poll()`, `ImagePage.heartbeat()`로 직접 부릅니다. |
| `suites/` | 테스트 스크립트 |
| `expected/` | 기대 결과 |
| `.work/` | 실행 중에 만드는 파일 (git 에 올리지 않음) |

## 테스트 목록

| 이름 | 서버 흉내 | 확인하는 것 |
| --- | --- | --- |
| `demo` | | 시연용 모드의 전체 흐름: 권한별 버튼, 대표 설계안, 사본, 최종안 이미지, 휴지통, Admin 화면, BYK 항목 관리 |
| `server` | ○ | 항목 단위 저장, 동시 추가, 수정 잠금, Admin 전용 동작, 휴지통, 권한 변경 시 로그아웃, BYK 항목 |
| `server-trash` | ○ | 휴지통 비우기의 Drive 파일 정리, 복원 |
| `deep-links` | | 버전·단계 주소, `링크 공유` |
| `save-experiment` | ○ | 실험안 작성의 저장 버튼(즉시 저장, 페이지에 머묾) |
| `save-comparisons` | ○ | `비교 이미지 저장` 버튼 |
| `lock-conflicts` | ○ | 수정 중인 곳과 충돌하는 동작 막기(버전 삭제, 단계 변경, 실험안 삭제, BYK 항목) |
| `lock-release` | ○ | 잠금이 풀리는 때(창 닫기, 저장 후 즉시, 같은 사람의 재진입) |
| `design-images` | ○ | 직접 작성한 설계안의 이미지 첨부(최대 10장, image 폴더, 저장·보기·빼기, 예전 화면의 저장, 휴지통 비우기) |
| `vote-criteria` | ○ | 의견수렴중의 투표 기준(작성·저장, 권한, 단계, 잠금, 예전 화면의 저장, 기존 시트) |
| `loading` | ○ | 로딩 속도: 로그인 때 미리 불러오기, 들어갈 때 바로 확인, 받은 이미지 보관(IndexedDB 흉내), 시트를 읽는 횟수 |
| `loading-nostore` | ○ | 브라우저 보관소를 쓸 수 없을 때에도 이미지가 나오는지 |
| `tickets` | ○ | Ticket 작성(모든 권한), Admin · Ticket 목록, 확인 / 처리 완료, 레드닷, 서버 검사 |
| `image-viewer` | | 이미지 크게 보기의 좌우 화살표, 빈 칸 |
| `overflow`, `overflow-narrow`, `overflow-phone`, `overflow-phone-small` | | 가로로 넘치는 요소가 없는지 (화면 폭 1366, 666, 400, 320) |
| `styles`, `styles-narrow`, `styles-phone` | | 화면 32개의 모든 요소의 계산된 스타일 (화면 폭 1366, 666, 400). CSS를 정리해도 모양이 그대로인지 확인합니다. |

## 알아 둘 점

- **실제 Apps Script에서 돌리는 테스트가 아닙니다.** `gas_shim.js`가 흉내 내지 않는 것(실제 시트·Drive의 속도와 제한, 도메인 로그인, iframe 안의 클립보드, 창을 닫는 순간의 요청)은 배포 후 직접 확인해야 합니다.
- `styles`는 글자 수나 날짜에 따라 달라지는 값(계산된 크기·위치)을 빼고 비교합니다. CSS를 크게 정리할 때는 `run.ps1 -Test styles -Pre "window.__layout = 1"`로 그 값까지 넣은 결과를 정리 전후로 직접 비교합니다. 어떤 요소가 달라졌는지는 `-Pre "window.__detail = '화면 이름'"`으로 봅니다.
- **화면 폭:** 헤드리스 Edge는 창을 약 550px 아래로 줄이지 못하고, 화면 폭은 창보다 34px 좁습니다(`-W 700` → 666px, 최소 518px). 휴대폰 폭은 `-Frame 400`처럼 화면을 그 폭의 프레임 안에 띄워서 봅니다.
- **저장 코드를 고칠 때:** `run.ps1 -Test server -Live -Sheets`는 결과 뒤에 저장된 내용 전체(모든 시트의 모든 행, Drive 파일, 스크립트 속성)를 붙입니다. 고치기 전 코드와 고친 뒤 코드로 각각 돌려 출력을 비교하면, 저장되는 데이터가 한 글자도 달라지지 않았는지 알 수 있습니다. 서버 흉내를 쓰는 테스트 6개(`server`, `server-trash`, `save-experiment`, `save-comparisons`, `lock-conflicts`, `lock-release`)에 모두 쓸 수 있습니다.
- 테스트는 `alert`를 띄우면 멈춥니다(헤드리스에서는 닫을 수 없음). `run-all.ps1`은 90초가 지나면 `HUNG`으로 적고 넘어갑니다.
- 테스트 계정(`ed@webtoon.com` 등)과 비밀번호는 흉내 낸 서버 안에서만 쓰는 가짜입니다.

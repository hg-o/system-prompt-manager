# Image Prompt Manager

프롬프트 버전과 실험(실험 설계 → 실험안 작성 → 의견수렴 → 실험완료 → 최종)을 관리하는 도구입니다.

## 실행 방식 두 가지

같은 화면 코드가 열린 곳에 따라 다르게 동작합니다.

| 어디서 열었나 | 동작 |
| --- | --- |
| **Google Apps Script 웹 앱** (`apps-script/`) | 실제로 저장합니다. 계정·버전·실험안·비교 이미지·투표·의견은 Google 스프레드시트 `database`에, 실험 설계안 파일은 Drive `file` 폴더에, 비교 이미지는 Drive `image` 폴더에 들어갑니다. |
| **정적 사이트** (Vercel, 또는 `index.html`을 직접 열기) | 시연용입니다. 서버 없이 샘플 데이터로 동작하고 새로고침하면 처음으로 돌아갑니다. 어떤 아이디·비밀번호로도 로그인됩니다. |

### Apps Script 웹 앱 설치 (처음 한 번)

1. [script.google.com](https://script.google.com/home)에서 프로젝트를 엽니다(새 프로젝트를 만들어도 되고 예전 프로젝트를 써도 됩니다).
2. `Code.gs`의 내용을 이 저장소의 `apps-script/Code.gs`로 모두 바꿉니다.
3. 파일 옆 **+ → HTML**로 `Index`, `Stylesheet`, `ImageScript`, `AppScript` 네 파일을 만들고(이름에 `.html`은 붙이지 않음), 같은 이름의 `apps-script/*.html` 내용을 붙여 넣은 뒤 저장합니다. 예전 프로젝트에 있던 `JavaScript` 파일은 지웁니다.
4. 편집기 위쪽 함수 목록에서 **`setup`**을 고르고 **실행**을 누릅니다. 권한 승인 창이 뜨면 승인합니다(스프레드시트와 Drive 접근). 실행하면 스프레드시트에 필요한 시트와 머리글이 만들어집니다.
5. **배포 → 새 배포 → 유형: 웹 앱**
   - 다음 사용자 인증 정보로 실행: **나**
   - 액세스 권한이 있는 사용자: **webtoon.com 내 모든 사용자**
6. 나온 웹 앱 URL을 열면 로그인 화면이 나옵니다.

코드를 고친 뒤에는 **배포 → 배포 관리 → 수정(연필) → 버전: 새 버전 → 배포**를 눌러야 반영됩니다(URL은 그대로).

### 화면 코드를 고쳤을 때

`index.html`, `style.css`, `image.js`, `app.js`를 고친 뒤 아래를 실행하면 `apps-script/`의 html 파일 네 개가 다시 만들어집니다. 만들어진 파일을 Apps Script 프로젝트에 붙여 넣고 새 버전으로 배포합니다.

```
python build_gas.py
```

### 저장 위치 (`apps-script/Code.gs` 맨 위 상수)

| 상수 | 대상 |
| --- | --- |
| `SPREADSHEET_ID` | 스프레드시트 `database` |
| `FILE_FOLDER_ID` | Drive 폴더 `file` (실험 설계안 파일: html, pptx, pdf, word) |
| `IMAGE_FOLDER_ID` | Drive 폴더 `image` (비교 이미지: png, jpg, jpeg) |

### 계정 승인

`ID 등록 및 권한 요청`으로 신청하면 `users` 시트에 한 줄이 생깁니다. `activate` 칸이 빈 칸이면 승인 대기, `TRUE`면 승인, `FALSE`면 반려입니다. 관리자가 시트에서 직접 `TRUE`로 바꾸면 로그인할 수 있습니다. 비밀번호는 원문이 아니라 해시(`password_hash`, `salt`)로 저장됩니다.

**시트에 계정을 직접 적을 때:** `name`, `ID`, `password`, `permission`(`Editor` / `Viewer` / `Admin`), `activate`(`TRUE`)를 적으면 됩니다. 그 계정으로 처음 로그인하면 `password` 칸의 글이 해시로 옮겨지고 `password` 칸은 비워집니다. `Admin`은 `Editor`와 같은 일을 할 수 있습니다.

## 파일

| 파일 | 설명 |
| --- | --- |
| `index.html` | 로그인 화면, ID 등록 및 권한 요청 모달, 신청 완료·승인 상태 안내, 로그인 후 Home 화면 |
| `style.css` | 스타일 |
| `app.js` | 로그인·화면 이동·공통 동작. Apps Script 안에서는 서버(`google.script.run`)를, 그 밖에서는 시연용 목업을 부름 |
| `image.js` | Feature / BYK / Gen Prompt 화면(영역별 프롬프트 버전·실험 관리) |
| `apps-script/Code.gs` | Apps Script 서버: 화면 띄우기, 로그인·권한 신청, 시트 읽기·쓰기, Drive 파일 올리기 |
| `apps-script/*.html` | Apps Script에 넣을 화면 파일. `build_gas.py`가 만든 것이므로 직접 고치지 않음 |
| `build_gas.py` | 위 html 파일을 만드는 스크립트 |
| `database.xlsx` | 데이터 구조 설명서(테이블·열·규칙) |

화면은 빌드 과정이 없는 정적 파일입니다. `index.html`을 브라우저로 열거나 Vercel 같은 정적 호스팅에 올리면 시연용으로 동작합니다.

## 화면 흐름

1. **로그인**: ID(회사 이메일)·PW 입력 → 로그인 → Home 화면(Feature, BYK, Gen Prompt 버튼). 버튼이나 왼쪽 사이드바로 각 화면에 들어가 프롬프트 버전과 실험을 관리합니다. BYK는 들어가면 하위 항목 드롭다운만 나오고, 항목(10개)을 골라야 화면이 나옵니다. 버전은 실험 설계 → 실험안 작성(실험안, 비교 이미지) → 의견수렴중(비교 이미지별 투표·의견) → 실험완료(Final 다듬기) → 최종(잠김) 순서로 진행하고, 지나간 단계는 보기 전용(자물쇠 표시)입니다. 의견수렴중부터는 `전단계로 돌아가기`로 한 단계씩 되돌릴 수 있습니다. 승인 대기·반려 계정이면 안내창(문의 담당자 표시)
2. **ID 등록 및 권한 요청**: 이름·아이디·비밀번호·권한 입력 → 권한 신청하기
3. **신청 완료 안내**: "권한이 신청되었습니다. 관리자 승인이 완료되면 로그인이 가능합니다." → 확인 또는 X로 닫으면 로그인 화면

## 입력 규칙 (화면에서 검사함)

| 항목 | 규칙 |
| --- | --- |
| 이름 | 1~100자 |
| 아이디 | `@webtoon.com` 이메일만 |
| 비밀번호 | 영문, 숫자, 기호를 모두 포함해 8자 이상 |
| 권한 | `Editor` 또는 `Viewer` |

## 개발자 인계

화면 동작 규칙, 서버 구조, 정해지지 않은 사항은 [HANDOFF.md](HANDOFF.md)에 정리되어 있습니다.

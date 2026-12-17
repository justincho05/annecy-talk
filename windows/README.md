# Annecy Talk 3.0 for Windows

## 설치와 첫 실행

- Windows 11 설정에서 **시스템 → 정보 → 시스템 종류**를 확인합니다. 일반 Intel·AMD PC는 **x64**, Snapdragon 등 ARM 기반 PC는 **arm64** 설치 파일을 실행합니다.
- [빌드 11 릴리스](https://github.com/justincho05/annecy-talk/releases/tag/v3.0.0-windows.11)에서 `Annecy-Talk-3.0.0-Windows-Build11-x64.exe` 또는 `Annecy-Talk-3.0.0-Windows-Build11-arm64.exe`를 받으세요. 현재 빌드에는 회사 코드 서명 인증서가 적용되어 있지 않습니다. 설치 전 신뢰하는 경로로 받은 체크섬과 파일 해시를 대조하세요. 조직 정책으로 차단될 때는 사내 담당자에게 서명된 패키지를 요청하세요.
- 기존 설치를 업데이트할 때는 먼저 **Ctrl+Q**로 완전히 종료합니다. 설치 후 시작 메뉴 또는 바탕 화면에서 **Annecy Talk**를 실행합니다. Node.js와 Electron, 한국어·영어 OCR은 설치 파일에 포함됩니다.
- 창을 닫으면 작업 표시줄의 알림 영역에서 실행이 유지됩니다. 아이콘을 클릭하면 창이 열립니다. **Ctrl+Q**를 누르거나 알림 영역에서 **완전히 종료**를 선택하면 로컬 팀 서버도 종료됩니다.

## Mac과 같은 팀 사용하기

처음 열리는 로컬 팀은 이 PC에 저장됩니다. 기존 팀에 연결하면 그 팀의 서버에서 대화와 파일을 불러옵니다. 로컬 대화 기록이 다른 팀으로 자동 전송되거나 합쳐지지 않습니다.

1. 새 멤버라면 Mac의 **멤버 초대 → 초대 링크 만들기**에서 발급한 일회용 링크를 준비합니다. 기존 직원 계정이라면 Mac에서 **멤버 초대 → 기존 멤버의 재접속 허용**을 눌러 재접속 주소를 확인합니다.
2. Windows 앱에서 **Annecy Talk → 팀 서버 연결** 또는 **Ctrl+Shift+O**를 선택합니다. 초대 링크 또는 재접속 주소를 붙여넣습니다. 초대 링크는 24시간 안에 한 번만 사용합니다.
3. 새 멤버는 이름과 계정을 등록합니다. 기존 멤버는 등록한 직원 계정으로 로그인합니다. 이후에는 마지막 서버 주소로 다시 접속합니다. **이 PC의 팀 열기**를 선택하면 독립된 로컬 팀으로 돌아옵니다.
4. Mac의 사내망 연결은 해당 Mac에서 앱을 실행하고 네트워크 연결을 허용한 동안에만 유지됩니다. Mac을 다시 켜면 재접속을 허용하세요. 주소가 바뀌었다면 새 주소를 입력하세요.

사내망 HTTP 연결은 암호화되지 않습니다. 신뢰하는 사설망에서만 사용하고 인터넷에 포트를 노출하지 마세요. Windows에서 로컬 팀을 다른 기기와 공유하려면 **멤버 초대**를 이용합니다. 사내 방화벽 규칙에 따라 연결이 제한될 수 있습니다. 상시 운영할 때는 HTTPS 회사 서버 주소를 등록하세요.

## 주요 기능

- **Ctrl+J**로 대화방 이동, **Ctrl+K**로 전체 검색, **Ctrl+F**로 현재 방 검색, **Ctrl+U**로 파일 첨부, **Ctrl+Shift+L**로 화면 잠금을 실행합니다. 파일당 상한은 1GiB입니다. 팀 정책이 더 낮으면 해당 정책이 적용됩니다.
- 화면 공유와 캡처는 이 PC의 로컬 팀 또는 HTTPS 팀에서 사용합니다. **화면 공유**를 누르면 선택 창에서 먼저 이름을 보여 주고 미리보기와 늦게 열린 창을 자동으로 불러옵니다. 원하는 창이 보이지 않으면 최소화를 해제하고 **새로고침**을 누르세요. 공유할 항목을 직접 선택하고 공유 종료 버튼으로 중단합니다. 영역 캡처와 최대 30초의 무음 녹화는 대화방에서 전송 전 첨부 내용을 확인할 수 있습니다.
- 앱에서 **도움말 → 로컬 AI 설치**를 선택하면 llama.cpp와 Qwen3 4B 모델을 약 2.5GB 내려받습니다. 다운로드가 완료되면 **Ctrl+Q**로 완전히 종료한 뒤 다시 실행합니다. 다른 팀 서버에 접속한 경우 번역은 그 팀의 서버 설정을 따릅니다. GPT API 키가 필요하지 않습니다.
- 알림과 자동 실행 설정은 Windows 사용자별로 적용됩니다. Windows에서 알림을 차단한 경우 **설정 → 시스템 → 알림**을 확인합니다.

## 설치와 데이터 경로

| 구분 | 위치 |
|---|---|
| 프로그램 | `%LOCALAPPDATA%\Programs\Annecy Talk` |
| 로컬 대화와 파일 | `%LOCALAPPDATA%\Annecy Talk\Data\talk.sqlite3` |
| 로컬 백업 | `%LOCALAPPDATA%\Annecy Talk\Data\backups` |
| 모델과 엔진 | `%LOCALAPPDATA%\Annecy Talk\local-ai` |
| 접속 설정과 브라우저 프로필 | `%LOCALAPPDATA%\Annecy Talk\server.json`, `Profile` |

완전히 종료한 뒤 데이터 폴더 전체를 백업하세요. **설정 → 앱 → 설치된 앱**에서 제거해도 데이터와 프로필이 남습니다. 공용 PC를 반납할 때는 먼저 로그아웃하고 사내 데이터 보관 지침을 따르세요.

## 개발자 빌드

저장소 루트에서 Node.js 24, pnpm 11, Docker, curl, unzip을 사용합니다. 빌드 도구와 런타임 버전, 외부 다운로드 해시는 `pnpm-lock.yaml`과 `build.mjs`에 고정되어 있습니다.

```sh
(cd windows && pnpm install --frozen-lockfile --ignore-scripts --store-dir ../.pnpm-store)
docker build -t annecy-nsis:3.08 - < windows/Builder.dockerfile
node windows/test.mjs
node windows/build.mjs x64
node windows/build.mjs arm64
node windows/verify.mjs
```

설치 파일은 각각 `work/win/x64`, `work/win/arm64`에 생성됩니다. 설치 파일에는 Git이 추적하는 공통 앱 파일과 Windows 실행 코드가 들어갑니다. `windows/desktop-test.mjs`는 별도 Mac용 Electron 45.8.1 실행 파일과 Playwright로 패키지에 포함된 화면을 검사합니다.

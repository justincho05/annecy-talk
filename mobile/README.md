# Annecy Talk 모바일 1.0 테스트판

모바일 화면과 서버를 기존 Annecy Talk 3.0 코드와 함께 관리합니다. 휴대폰은 팀 서버에 접속하는 클라이언트입니다. 팀 서버가 켜져 있어야 메시지와 파일이 동기화됩니다.

## 기존 계정으로 연결

1. Mac에서 **환경설정 → 직원 계정**을 확인합니다. 같은 계정으로 로그인하려면 아이디와 비밀번호가 등록되어 있어야 합니다.
2. Mac과 휴대폰을 신뢰할 수 있는 같은 Wi-Fi에 연결합니다. Mac에서 **멤버 초대 → 기존 멤버의 재접속 허용**을 누릅니다. 표시된 팀 루트 주소를 사용합니다. Mac을 재실행하면 공유를 다시 켜야 합니다.
3. 휴대폰에서 아래 방법으로 앱을 열고 직원 계정으로 로그인합니다. 회사 서버가 있다면 HTTPS 주소를 사용합니다. VPN 또는 네트워크 격리 설정에 따라 같은 Wi-Fi에서도 연결이 제한될 수 있습니다.
4. **대화**에서 방을 고르고 전송 버튼으로 보냅니다. 키보드의 줄바꿈을 누르면 새 줄이 생깁니다. **멤버 · 파일 · 할 일 · 더보기**에서 다른 기능을 엽니다. 파일 크기는 서버의 기존 한도인 파일당 1GB입니다. 모바일에서 최대 크기 전송은 검증하지 않았습니다.

**내 휴대폰 연결**은 Mac과 별도 멤버로 1:1 대화를 시험하는 일회용 링크입니다. 기존 계정을 동기화하려면 위의 재접속 주소를 사용하세요. 새 사용자는 초대 링크로 가입합니다. 개인 초대 링크는 공유하거나 홈 화면에 저장하지 마세요.

## Android

- Android 9 이상과 최신 Android System WebView를 사용하세요. 로컬 테스트 서명된 `Annecy-Talk-Android-test.apk`를 기기로 옮겨 설치하고 **팀에 연결하기**에 팀 주소를 입력합니다. Play 스토어 배포용 키는 포함하지 않았습니다.
- 파일 선택과 저장은 Android 시스템 화면을 이용합니다. **더보기 → 팀 주소 변경**으로 다른 서버를 선택할 수 있습니다. 이 작업 후에도 기존 서버의 세션은 유지될 수 있으므로 공용 기기에서는 먼저 로그아웃합니다.

## iPhone

- Safari에서 **팀 루트 주소**를 엽니다. **공유 → 홈 화면에 추가**를 선택하고 **웹 앱으로 열기** 항목이 보이면 켭니다. 추가한 Annecy Talk 아이콘에서 로그인합니다. [Apple 설치 안내](https://support.apple.com/ko-kr/guide/iphone/iphea86e5236/27/ios/27)
- iPhone 홈 화면에서 최신 모바일 메뉴를 보려면 이 버전의 서버가 필요합니다. Apple Silicon Mac에서는 `Annecy-Talk-Mac-Mobile-Host.zip`을 별도 폴더에 풀고, 기존 앱에서 작성 중인 글을 저장한 뒤 ⌘Q로 완전히 종료하고 새 앱을 실행합니다. 두 앱이 같은 로컬 데이터 폴더를 사용하므로 동시에 실행하지 마세요. Mac용 테스트 빌드는 로컬 서명되었고 공증되지 않았습니다.
- iOS 16 이상용 Swift 프로젝트는 `mobile/ios/AnnecyTalk.xcodeproj`입니다. 압축을 풀 때 `app`, `mobile/shared` 폴더도 유지합니다. Xcode에서 AnnecyTalk 타깃의 Signing & Capabilities에서 본인의 Team과 고유한 Bundle Identifier를 지정해 실제 기기에 빌드합니다. 이 패키지에는 서명된 IPA가 없습니다.

## 동작 범위

- Android WebView와 iOS WKWebView가 기존 팀 서버의 UI를 엽니다. 모바일 메뉴가 없는 3.0 서버에 접속하는 경우 앱에 포함한 `mobile.js`와 `mobile.css`를 적용합니다. 모바일 웹은 서버가 제공하는 버전을 사용합니다.
- HTTPS 팀 루트 주소를 권장합니다. 네이티브 클라이언트는 HTTP를 사설 IPv4 주소에서만 경고 후 허용합니다. HTTP에서는 로그인 정보와 메시지가 전송 중 암호화되지 않습니다. Mac 공유 포트를 외부에 공개하지 마세요.
- 앱에서 마지막 팀 주소만 연결 설정으로 저장합니다. 인증 세션과 작성 중 내용은 기기의 WebView 저장소에 남을 수 있습니다. 팀을 바꾸기 전 필요한 경우 로그아웃합니다.
- 앱이 닫혀 있을 때의 APNs, FCM 푸시, 모바일 화면 송출, 앱스토어 심사와 배포는 이번 테스트 범위에 포함되지 않습니다.

## 개발과 확인

저장소 루트에서 실행합니다. Android 빌드는 JDK 17, Android SDK Platform 36과 Build Tools 36.0.0을 사용합니다. `ANDROID_HOME`을 SDK 경로로 정하고 필요한 경우 `BUILD_TOOLS_DIR`을 지정합니다.

```sh
bash mobile/android/build.sh
bash mobile/check.sh
node tests/mobile.mjs
node tests/phone.mjs
```

APK와 개발용 서명 키는 Git이 무시하는 `work/mobile`에 생성됩니다. 같은 테스트 앱을 업데이트할 때는 같은 서명 키가 필요합니다. `mobile/check.sh`는 Swift와 Java로 팀 주소와 출처 제한을 검사합니다. 브라우저 검사는 루트 README에 안내된 Node.js 24와 Playwright Chromium이 필요합니다.

iOS 시뮬레이터 빌드는 iOS SDK가 포함된 Xcode에서 아래 명령으로 확인합니다.

```sh
xcodebuild -project mobile/ios/AnnecyTalk.xcodeproj -scheme AnnecyTalk -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' CODE_SIGNING_ALLOWED=NO build
```

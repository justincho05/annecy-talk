Unicode true
!include "MUI2.nsh"
!include "x64.nsh"
!include "arch.nsh"
!define PRODUCT "Annecy Talk"
!define REMOVEKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AnnecyTalk"
!define APPPATH "$LOCALAPPDATA\Programs\Annecy Talk"
!define MUI_ICON "package/resources/Talk.ico"
!define MUI_UNICON "package/resources/Talk.ico"
Name "${PRODUCT}"
OutFile "${SETUP}"
RequestExecutionLevel user
InstallDir "${APPPATH}"
SetCompressor zlib
ManifestDPIAware true
VIProductVersion "3.0.0.10"
VIAddVersionKey "ProductName" "Annecy Talk"
VIAddVersionKey "FileDescription" "Annecy Talk for Windows ${ARCH}"
VIAddVersionKey "FileVersion" "3.0.0.10"
VIAddVersionKey "LegalCopyright" "Annecy Talk"
!define MUI_WELCOMEPAGE_TITLE "Annecy Talk 3.0"
!define MUI_WELCOMEPAGE_TEXT "현재 Windows 사용자 계정에 설치합니다.$\r$\n$\r$\n업데이트할 때는 먼저 작업 표시줄의 Annecy Talk 아이콘을 오른쪽 클릭하고 완전히 종료해 주세요.$\r$\n$\r$\n기존 대화와 파일은 별도의 사용자 폴더에 보관됩니다."
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\Annecy Talk.exe"
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

!macro CheckClosed
  IfFileExists "$INSTDIR\Annecy Talk.exe" 0 done
  IfFileExists "$INSTDIR\Uninstall.exe" checkRunning 0
  MessageBox MB_OK|MB_ICONSTOP "설치 경로에 다른 파일이 있습니다." /SD IDOK
  Abort
  checkRunning:
    ClearErrors
    FileOpen $0 "$INSTDIR\Annecy Talk.exe" a
    IfErrors busy
    FileClose $0
    Goto done
  busy:
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Annecy Talk를 완전히 종료한 후 다시 시도하세요." /SD IDCANCEL IDRETRY checkRunning
    Abort
  done:
!macroend

Function .onInit
  StrCpy $INSTDIR "${APPPATH}"
  !if "${ARCH}" == "arm64"
    ${IfNot} ${IsNativeARM64}
      MessageBox MB_OK|MB_ICONSTOP "ARM64 전용입니다. Intel 또는 AMD PC는 x64 설치 파일을 사용하세요." /SD IDOK
      Abort
    ${EndIf}
  !else
    ${IfNot} ${IsNativeAMD64}
    ${AndIfNot} ${IsNativeARM64}
      MessageBox MB_OK|MB_ICONSTOP "64비트 Windows가 필요합니다." /SD IDOK
      Abort
    ${EndIf}
  !endif
  !insertmacro CheckClosed
FunctionEnd
Section
  SetShellVarContext current
  SetOutPath "$INSTDIR"
  File /r "package/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortCut "$SMPROGRAMS\Annecy Talk.lnk" "$INSTDIR\Annecy Talk.exe"
  CreateShortCut "$DESKTOP\Annecy Talk.lnk" "$INSTDIR\Annecy Talk.exe"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayName" "Annecy Talk"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayVersion" "3.0.0.10"
  WriteRegStr HKCU "${REMOVEKEY}" "DisplayIcon" "$INSTDIR\Annecy Talk.exe"
  WriteRegStr HKCU "${REMOVEKEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${REMOVEKEY}" "NoRepair" 1
SectionEnd

Function un.onInit
  StrCpy $INSTDIR "${APPPATH}"
  !insertmacro CheckClosed
FunctionEnd
Section "Uninstall"
  SetShellVarContext current
  Delete "$SMPROGRAMS\Annecy Talk.lnk"
  Delete "$DESKTOP\Annecy Talk.lnk"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "AnnecyTalk"
  DeleteRegKey HKCU "${REMOVEKEY}"
  SetOutPath "$TEMP"
  !include "clean.nsh"
  ; Let the original launcher release the executable before removing it.
  StrCpy $1 15
  retryCleanup:
    Delete "$INSTDIR\Uninstall.exe"
    IfFileExists "$INSTDIR\Uninstall.exe" 0 cleaned
    Sleep 300
    IntOp $1 $1 - 1
    IntCmp $1 0 stillBusy retryCleanup retryCleanup
  stillBusy:
    InitPluginsDir
    Rename "$INSTDIR\Uninstall.exe" "$PLUGINSDIR\AnnecyRemove.exe"
  cleaned:
    RMDir "$INSTDIR"
SectionEnd

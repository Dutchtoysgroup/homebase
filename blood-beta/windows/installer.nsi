Unicode true
RequestExecutionLevel user
ManifestDPIAware true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!include "x64.nsh"
!include "WinVer.nsh"
!include "FileFunc.nsh"
!ifndef VERSION
  !error "Pass /DVERSION=x.y.z"
!endif
!define APP "Homebase Blood"
!define EXE "Homebase Blood.exe"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\com.dutchtoysgroup.homebase.blood_is1"
!define MUI_ICON "..\out\win\Homebase.ico"
!define MUI_UNICON "..\out\win\Homebase.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Homebase Blood.exe"
Name "Homebase Blood"
OutFile "..\out\Homebase-Blood-Windows-x64-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Homebase Blood"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "Homebase Blood"
VIAddVersionKey "FileDescription" "Homebase Blood"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Dutch Toys Group"
!ifdef SIGNER
  !uninstfinalize 'signtool.exe sign /sha1 ${SIGNER} /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 "%1"' = 0
!endif
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Dutch"

Function .onInit
  ${IfNot} ${RunningX64}
  ${OrIfNot} ${AtLeastBuild} 17763
    MessageBox MB_ICONSTOP "Windows 10 (1809+) / Windows 11 x64"
    Abort
  ${EndIf}
FunctionEnd

; The app keeps running in the tray. Ask it to quit, then wait until its file is
; free. An update started by the app itself is already on its way out.
!macro StopApp un
Function ${un}StopApp
  FindWindow $0 "HomebaseBlood"
  ${If} $0 <> 0
    System::Call 'user32::PostMessage(p r0, i 0x8005, p 0, p 0)'
  ${EndIf}
  StrCpy $1 0
  ${Do}
    ${IfNot} ${FileExists} "$INSTDIR\${EXE}"
      ${Break}
    ${EndIf}
    ClearErrors
    FileOpen $2 "$INSTDIR\${EXE}" a
    ${IfNot} ${Errors}
      FileClose $2
      ${Break}
    ${EndIf}
    Sleep 250
    IntOp $1 $1 + 1
  ${LoopUntil} $1 >= 120
FunctionEnd
!macroend
!insertmacro StopApp ""
!insertmacro StopApp "un."

Function .onInstSuccess
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/RELAUNCH" $1
  ${IfNot} ${Errors}
    Exec '"$INSTDIR\${EXE}"'
  ${EndIf}
FunctionEnd

Section
  SetRegView 64
  SetShellVarContext current
  Call StopApp
  SetOutPath "$INSTDIR"
  File "..\out\app\Homebase Blood.exe"
  File "..\out\app\Blood-LICENSE.txt"
  File "..\out\app\WebView2-LICENSE.txt"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  ; Replace only the redundant files from a previous 0.1 Inno installation.
  ReadRegStr $0 HKCU "${KEY}" "InstallLocation"
  ${If} $0 == "$INSTDIR\"
  ${OrIf} $0 == "$INSTDIR"
    Delete "$INSTDIR\HomebaseCore.dll"
    Delete "$INSTDIR\HomebaseCore.lib"
    Delete "$INSTDIR\Microsoft.Web.WebView2.Core.dll"
    Delete "$INSTDIR\Microsoft.Web.WebView2.WinForms.dll"
    Delete "$INSTDIR\WebView2Loader.dll"
    Delete "$INSTDIR\unins000.dat"
    Delete "$INSTDIR\unins000.exe"
  ${EndIf}
  CreateShortCut "$SMPROGRAMS\Homebase Blood.lnk" "$INSTDIR\Homebase Blood.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "Publisher" "Dutch Toys Group"
  WriteRegStr HKCU "${KEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
  SectionGetSize 0 $0
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  SetRegView 64
  SetShellVarContext current
  Call un.StopApp
  Delete "$SMPROGRAMS\Homebase Blood.lnk"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\Blood-LICENSE.txt"
  Delete "$INSTDIR\WebView2-LICENSE.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
SectionEnd

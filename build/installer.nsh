; Videofly.exe özgün Electron dosyasıdır (bkz. electron-builder.yml); simge bu yüzden ayrı dosyadan verilir.
!macro videoflyLink LINK
  ${if} ${FileExists} "${LINK}"
    CreateShortCut "${LINK}" "$appExe" "" "$INSTDIR\resources\icon.ico" 0 "" "" "${APP_DESCRIPTION}"
    WinShell::SetLnkAUMI "${LINK}" "${APP_ID}"
  ${endif}
!macroend

!macro customInstall
  !insertmacro videoflyLink "$newStartMenuLink"
  !insertmacro videoflyLink "$newDesktopLink"
  WriteRegStr SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayIcon" "$INSTDIR\resources\icon.ico"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, i 0, i 0)'
!macroend
